import { inView, scroll } from "motion";
import { animate } from "motion/mini";

import { type Cell, rasterize, rasterizeRamp } from "./ascii.ts";
import { DESKTOP_QUERY } from "./boot.ts";
import {
  type Box,
  dropDistance,
  dropIn,
  easeGaze,
  type Gaze,
  gazeAt,
  gazeSettled,
  heroBox,
  inDropIn,
  NO_GAZE,
  type Point,
  runFrame,
  type Start,
  type Viewport,
  withGaze,
} from "./drop-in.ts";
import { SKI_RIDER_TAG } from "./element.ts";
import {
  airRange,
  CELL,
  type Kicker,
  kickerCenter,
  kickerGrid,
  placeKicker,
  trickAt,
} from "./features.ts";
import {
  type Course,
  keyframes,
  pathD,
  riderAt,
  riderRange,
  riderY,
  samplePath,
  type Side,
  TRACK_OFFSET,
  type Zone,
} from "./path.ts";
import { type KickerFrame, loadSkier, type Skier3D } from "./skier-3d.ts";
import { MODEL_FILE } from "./skier-view.ts";

const SVG_NS = "http://www.w3.org/2000/svg";

const TRACK_COLOR = "#b8c8e2";

const RUNNING_STATE = "running";

const PROOF_VALUE_SELECTOR = "[data-proof-value]";

const HERO_SKIER_SELECTOR = "[data-hero-skier]";

const MODEL_URL = `/${MODEL_FILE}`;

const GAP_ID = "air-gap";

type KickerStyle = "ramp" | "dither" | "skin";

const KICKER_STYLES = new Map<string, KickerStyle>([
  ["1", "ramp"],
  ["2", "dither"],
  ["3", "skin"],
]);

const kickerStyle = (): KickerStyle =>
  KICKER_STYLES.get(
    new URLSearchParams(window.location.search).get("kicker") ?? ""
  ) ?? "dither";

const SHADOW = { length: 64, opacity: 0.45, shift: 150, shrink: 0.45 } as const;

const STYLE = `
.tracks { position: absolute; left: 0; top: 0; overflow: visible; }
.kicker { position: fixed; left: 0; top: 0; margin: 0; font: 500 ${CELL.height}px/${CELL.height}px var(--font-mono, ui-monospace, monospace); letter-spacing: 0; white-space: pre; pointer-events: none; visibility: hidden; }
.kicker .edge { color: #0f1b2d; }
.skin { position: fixed; left: 0; top: 0; pointer-events: none; visibility: hidden; }
.kicker .fill { color: #3a5a8c; }
.shadow { position: fixed; left: 0; top: 0; width: 30px; height: ${SHADOW.length}px; margin: -${SHADOW.length / 2}px 0 0 -15px; font: 500 10px/8px var(--font-mono, ui-monospace, monospace); color: #0f1b2d; white-space: pre; pointer-events: none; visibility: hidden; }
.track { fill: none; stroke: ${TRACK_COLOR}; stroke-width: 2.5; stroke-linecap: round; stroke-dasharray: 1 1; stroke-dashoffset: 1; }
.stage { position: fixed; inset: 0; display: block; width: 100%; height: 100%; pointer-events: none; visibility: hidden; }
`;

const isSide = (value: string | undefined): value is Side =>
  value === "left" || value === "right";

const measureZones = (
  page: HTMLElement,
  pageTop: number
): ReadonlyArray<Zone> =>
  Array.from(page.querySelectorAll<HTMLElement>("[data-side]"))
    .flatMap((element) => {
      const { side } = element.dataset;
      const box = element.getBoundingClientRect();
      const top = box.top + window.scrollY - pageTop;

      return isSide(side) ? [{ bottom: top + box.height, side, top }] : [];
    })
    .toSorted((a, b) => a.top - b.top);

const measureHero = (page: HTMLElement, viewport: Viewport): Box => {
  const element = page.querySelector(HERO_SKIER_SELECTOR);
  const box = element?.getBoundingClientRect();

  return box === undefined || box.width === 0
    ? heroBox(viewport)
    : {
        size: box.width,
        x: box.left + box.width / 2,
        y: box.top + window.scrollY + box.height / 2,
      };
};

const svgElement = (name: string): SVGElement =>
  document.createElementNS(SVG_NS, name);

type Run = Readonly<{ stop: () => void }>;

const NO_RUN: Run = { stop: () => undefined };

type Place = Readonly<{
  viewport: Viewport;
  course: Course;
  left: number;
  top: number;
}>;

type Stage = Place &
  Readonly<{ from: Box; to: Start; kicker: Kicker | undefined }>;

const SHADOW_TEXT = [
  " ░▒░ ",
  "░▓▓▓░",
  "▒███▒",
  "▒███▒",
  "░▓▓▓░",
  " ▒▒▒ ",
  " ░▒░ ",
  " ░ ░ ",
].join("\n");

const cellRuns = (row: ReadonlyArray<Cell>): ReadonlyArray<Cell> =>
  row.reduce<Array<Cell>>((runs, cell) => {
    const last = runs.at(-1);

    if (last !== undefined && last.tone === cell.tone) {
      runs[runs.length - 1] = {
        glyph: last.glyph + cell.glyph,
        tone: cell.tone,
      };
    } else {
      runs.push(cell);
    }

    return runs;
  }, []);

const onScreen = (place: Place, scrollY: number): Start => {
  const rider = riderAt(
    place.course,
    scrollY,
    place.viewport.height,
    place.top
  );

  return {
    heading: rider.heading,
    x: place.left + rider.x,
    y: rider.y + place.top - scrollY,
  };
};

class SkiRider extends HTMLElement {
  readonly #internals = this.attachInternals();

  readonly #tracks = svgElement("svg");

  readonly #trackPaths = [svgElement("path"), svgElement("path")];

  readonly #gap = svgElement("rect");

  readonly #kicker = document.createElement("pre");

  readonly #skin = document.createElement("canvas");

  readonly #style = kickerStyle();

  readonly #shadow = document.createElement("pre");

  #run: Run = NO_RUN;

  #frame = 0;

  #drawFrame = 0;

  #generation = 0;

  #skier: Skier3D | undefined;

  #stage: Stage | undefined;

  #pointer: Point | undefined;

  #gaze: Gaze = NO_GAZE;

  #observer: ResizeObserver | undefined;

  readonly #schedule = (): void => {
    cancelAnimationFrame(this.#frame);
    this.#frame = requestAnimationFrame(() => this.#layout());
  };

  readonly #onPointer = (event: PointerEvent): void => {
    this.#pointer = { x: event.clientX, y: event.clientY };
    this.#requestDraw();
  };

  readonly #onPointerLeave = (): void => {
    this.#pointer = undefined;
    this.#requestDraw();
  };

  readonly #requestDraw = (): void => {
    if (this.#drawFrame === 0) {
      this.#drawFrame = requestAnimationFrame(() => {
        this.#drawFrame = 0;
        this.#draw();
      });
    }
  };

  connectedCallback(): void {
    const root = this.shadowRoot ?? this.attachShadow({ mode: "open" });

    if (root.childElementCount === 0) {
      this.#render(root);
    }

    const page = this.parentElement;

    if (page !== null) {
      this.#observer = new ResizeObserver(this.#schedule);
      this.#observer.observe(page);
    }

    window.addEventListener("resize", this.#schedule);
    window.addEventListener("scroll", this.#requestDraw, { passive: true });
    window.addEventListener("pointermove", this.#onPointer, { passive: true });
    document.documentElement.addEventListener(
      "pointerleave",
      this.#onPointerLeave
    );
    document.addEventListener("visibilitychange", this.#requestDraw);
    void document.fonts.ready.then(this.#schedule);
    this.#load(root);
    this.#schedule();
  }

  disconnectedCallback(): void {
    this.#generation += 1;
    cancelAnimationFrame(this.#frame);
    cancelAnimationFrame(this.#drawFrame);
    this.#drawFrame = 0;
    window.removeEventListener("resize", this.#schedule);
    window.removeEventListener("scroll", this.#requestDraw);
    window.removeEventListener("pointermove", this.#onPointer);
    document.documentElement.removeEventListener(
      "pointerleave",
      this.#onPointerLeave
    );
    document.removeEventListener("visibilitychange", this.#requestDraw);
    this.#observer?.disconnect();
    this.#observer = undefined;
    this.#stop();
    this.#skier?.canvas.remove();
    this.#skier?.dispose();
    this.#skier = undefined;
    this.#stage = undefined;
    this.#internals.states.delete(RUNNING_STATE);
  }

  #render(root: ShadowRoot): void {
    const style = document.createElement("style");

    style.textContent = STYLE;
    const mask = svgElement("mask");
    const open = svgElement("rect");

    mask.id = GAP_ID;
    mask.setAttribute("maskUnits", "userSpaceOnUse");
    open.setAttribute("fill", "white");
    open.setAttribute("width", "100%");
    open.setAttribute("height", "100%");
    this.#gap.setAttribute("fill", "black");
    this.#gap.setAttribute("width", "100%");
    this.#gap.setAttribute("height", "0");
    mask.append(open, this.#gap);
    this.#tracks.append(mask);
    this.#tracks.classList.add("tracks");
    this.#tracks.setAttribute("aria-hidden", "true");
    this.#trackPaths.forEach((track) => {
      track.classList.add("track");
      track.setAttribute("pathLength", "1");
      track.setAttribute("mask", `url(#${GAP_ID})`);
      this.#tracks.append(track);
    });
    this.#kicker.classList.add("kicker");
    this.#kicker.setAttribute("aria-hidden", "true");
    this.#shadow.classList.add("shadow");
    this.#shadow.setAttribute("aria-hidden", "true");
    this.#shadow.textContent = SHADOW_TEXT;
    this.#skin.classList.add("skin");
    this.#skin.setAttribute("aria-hidden", "true");
    root.append(style, this.#tracks, this.#kicker, this.#skin, this.#shadow);
  }

  #load(root: ShadowRoot): void {
    const generation = this.#generation;

    loadSkier(MODEL_URL, window.devicePixelRatio).then(
      (skier) => this.#adopt(root, generation, skier),
      () => false
    );
  }

  #adopt(root: ShadowRoot, generation: number, skier: Skier3D): boolean {
    if (generation !== this.#generation) {
      skier.dispose();

      return false;
    }

    skier.canvas.classList.add("stage");
    skier.canvas.setAttribute("aria-hidden", "true");
    root.append(skier.canvas);
    this.#skier = skier;
    this.#schedule();

    return true;
  }

  #stop(): void {
    this.#run.stop();
    this.#run = NO_RUN;
  }

  #layout(): void {
    const page = this.parentElement;

    this.#stop();

    if (
      page === null ||
      this.#skier === undefined ||
      !window.matchMedia(DESKTOP_QUERY).matches
    ) {
      this.#stage = undefined;
      this.#kicker.style.visibility = "hidden";
      this.#skin.style.visibility = "hidden";
      this.#shadow.style.visibility = "hidden";
      this.#internals.states.delete(RUNNING_STATE);

      return;
    }

    const root = document.documentElement;
    const pageBox = page.getBoundingClientRect();
    const pageTop = pageBox.top + window.scrollY;
    const width = page.clientWidth;
    const height = page.offsetHeight;

    const viewport: Viewport = {
      height: root.clientHeight,
      width: root.clientWidth,
    };

    const drop = dropDistance(viewport);
    const course: Course = { width, zones: measureZones(page, pageTop) };

    const range = riderRange(
      root.scrollHeight,
      root.clientHeight,
      pageTop,
      drop
    );

    const center = samplePath(course, range);

    const sides = [-TRACK_OFFSET, TRACK_OFFSET].map((offset) =>
      samplePath(course, range, offset)
    );

    this.#tracks.setAttribute("width", String(width));
    this.#tracks.setAttribute("height", String(height));
    this.#tracks.setAttribute("viewBox", `0 0 ${width} ${height}`);

    const animations = this.#trackPaths.flatMap((track, index) => {
      const points = sides[index];

      if (points === undefined) {
        return [];
      }

      const frames = keyframes(center, points, drop);

      track.setAttribute("d", pathD(points));

      return [
        animate(
          track,
          {
            strokeDashoffset: frames.distances.map((distance) =>
              (1 - distance).toFixed(4)
            ),
          },
          { duration: 1, ease: "linear", times: [...frames.times] }
        ),
      ];
    });

    const stops = animations.map((animation) => scroll(animation));

    this.#run = {
      stop: () => {
        stops.forEach((stop) => stop());
        animations.forEach((animation) => animation.cancel());
      },
    };

    const place: Place = {
      course,
      left: pageBox.left,
      top: pageTop,
      viewport,
    };

    const kicker = placeKicker(course, range);
    const gap = kicker === undefined ? undefined : airRange(kicker);

    this.#gap.setAttribute("y", String(gap?.start ?? 0));
    this.#gap.setAttribute(
      "height",
      String(gap === undefined ? 0 : gap.end - gap.start)
    );

    this.#stage = {
      ...place,
      from: measureHero(page, viewport),
      kicker,
      to: onScreen(place, drop),
    };
    this.#draw();
    this.#internals.states.add(RUNNING_STATE);
  }

  #drawShadow(rider: Start, yaw: number, lift: number, airborne: number): void {
    placeShadow(this.#shadow, rider, yaw, lift, airborne);
  }

  #drawKicker(stage: Stage, skier: Skier3D, scrollY: number): void {
    const { kicker, viewport } = stage;

    const toScreen = (point: Point): Point => ({
      x: stage.left + point.x,
      y: point.y + stage.top - scrollY,
    });

    const grid =
      kicker === undefined
        ? undefined
        : kickerGrid(toScreen(kickerCenter(kicker)), viewport);

    if (kicker === undefined || grid === undefined) {
      this.#kicker.style.visibility = "hidden";
      this.#skin.style.visibility = "hidden";

      return;
    }

    const frame = {
      grid,
      heading: kicker.heading,
      lip: toScreen({ x: kicker.x, y: kicker.lip }),
      viewport,
    };

    if (this.#style === "skin") {
      this.#drawSkin(skier, frame);

      return;
    }

    const pixels = skier.drawKicker(frame);

    const cells =
      this.#style === "ramp" ? rasterizeRamp(pixels) : rasterize(pixels);

    const rows = cells.map((row) => {
      const line = document.createElement("span");

      line.append(
        ...cellRuns(row).map((run) => {
          const span = document.createElement("span");

          span.className = run.tone;
          span.textContent = run.glyph;

          return span;
        }),
        "\n"
      );

      return line;
    });

    this.#kicker.replaceChildren(...rows);
    this.#kicker.style.transform = `translate(${grid.left}px, ${grid.top}px)`;
    this.#kicker.style.visibility = "visible";
  }

  #drawSkin(skier: Skier3D, frame: KickerFrame): void {
    const picture = skier.drawKickerSkin(frame);
    const context = this.#skin.getContext("2d");
    const { grid } = frame;

    if (context === null) {
      return;
    }

    this.#skin.width = picture.width;
    this.#skin.height = picture.height;
    this.#skin.style.width = `${grid.cols * CELL.width}px`;
    this.#skin.style.height = `${grid.rows * CELL.height}px`;
    context.putImageData(
      new ImageData(picture.data, picture.width, picture.height),
      0,
      0
    );
    this.#skin.style.transform = `translate(${grid.left}px, ${grid.top}px)`;
    this.#skin.style.visibility = "visible";
  }

  #draw(): void {
    const stage = this.#stage;
    const skier = this.#skier;

    if (stage === undefined || skier === undefined || document.hidden) {
      return;
    }

    const { scrollY } = window;

    skier.canvas.style.visibility = "visible";
    this.#drawKicker(stage, skier, scrollY);

    if (!inDropIn(scrollY, stage.viewport)) {
      const rider = onScreen(stage, scrollY);

      const trick =
        stage.kicker === undefined
          ? undefined
          : trickAt(
              stage.kicker,
              riderY(scrollY, stage.viewport.height, stage.top)
            );

      const frame = runFrame(rider, trick);

      skier.draw({ ...frame, viewport: stage.viewport });
      this.#drawShadow(
        rider,
        frame.yaw,
        trick?.lift ?? 0,
        trick?.airborne ?? 0
      );

      return;
    }

    this.#shadow.style.visibility = "hidden";

    const frame = dropIn(scrollY, stage.viewport, stage.from, stage.to);

    const target =
      this.#pointer === undefined
        ? NO_GAZE
        : gazeAt(this.#pointer, frame.box, stage.viewport);

    this.#gaze = gazeSettled(this.#gaze, target)
      ? target
      : easeGaze(this.#gaze, target);

    skier.draw({ ...withGaze(frame, this.#gaze), viewport: stage.viewport });

    if (!gazeSettled(this.#gaze, target)) {
      this.#requestDraw();
    }
  }
}

const placeShadow = (
  shadow: HTMLElement,
  rider: Start,
  yaw: number,
  lift: number,
  airborne: number
): void => {
  if (airborne <= 0) {
    shadow.style.visibility = "hidden";

    return;
  }

  const shift = SHADOW.shift * lift;

  shadow.style.visibility = "visible";
  shadow.style.opacity = String(SHADOW.opacity * Math.min(1, airborne * 3));
  shadow.style.transform = `translate(${(rider.x + shift).toFixed(1)}px, ${(rider.y + shift * 0.6).toFixed(1)}px) rotate(${(-yaw).toFixed(4)}rad) scale(${(1 - SHADOW.shrink * lift).toFixed(3)})`;
};

const popProofValues = (): void => {
  const seen = new WeakSet<Element>();
  const values = Array.from(document.querySelectorAll(PROOF_VALUE_SELECTOR));

  inView(PROOF_VALUE_SELECTOR, (element) => {
    if (seen.has(element)) {
      return;
    }

    seen.add(element);
    void animate(
      element,
      {
        transform: ["none", "translateY(-4px) scale(1.12)", "none"],
      },
      {
        delay: Math.max(0, values.indexOf(element)) * 0.08,
        duration: 0.5,
        ease: "easeOut",
      }
    );
  });
};

export const register = (): void => {
  if (customElements.get(SKI_RIDER_TAG) === undefined) {
    customElements.define(SKI_RIDER_TAG, SkiRider);
  }

  popProofValues();
};
