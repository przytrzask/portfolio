import {
  type Course,
  crossings,
  headingAt,
  type Point,
  type Range,
  xAt,
} from "./path.ts";

export const KICKER = {
  approach: 50,
  height: 36,
  land: 80,
  lead: 20,
  maxAir: 240,
  minAir: 110,
  ramp: 84,
  shift: 0.07,
  straight: 0.6,
  table: 12,
  width: 92,
} as const;

export const TRICK = {
  grab: { from: 0.2, to: 0.8 },
  land: 0.4,
  lift: 0.5,
  load: 0.25,
  pop: 0.45,
  rampLift: 0.08,
} as const;

export const TURN = Math.PI * 2;

export type GrabKind = "safety" | "mute";

export type TrickName = Readonly<{
  spins: number;
  flips: number;
  grab: GrabKind;
}>;

export const TRICKS: ReadonlyArray<TrickName> = [
  { flips: 0, grab: "safety", spins: 1 },
  { flips: 1, grab: "mute", spins: 0 },
  { flips: 0, grab: "mute", spins: 1 },
  { flips: 1, grab: "safety", spins: 0 },
  { flips: 0, grab: "mute", spins: 2 },
];

export type Kicker = Readonly<{
  lip: number;
  x: number;
  heading: number;
  air: number;
  trick: TrickName;
}>;

export type Trick = Readonly<{
  lift: number;
  airborne: number;
  spin: number;
  flip: number;
  crouch: number;
  grab: number;
  kind: GrabKind;
  tuck: number;
}>;

export const NO_TRICK: Trick = {
  airborne: 0,
  crouch: 0,
  flip: 0,
  grab: 0,
  kind: "safety",
  lift: 0,
  spin: 0,
  tuck: 0,
};

const clamp01 = (value: number): number => Math.min(1, Math.max(0, value));

const smootherstep = (t: number): number => t * t * t * (t * (t * 6 - 15) + 10);

const bump = (from: number, to: number, y: number): number =>
  y <= from || y >= to
    ? 0
    : Math.sin((Math.PI * (y - from)) / (to - from)) ** 2;

const RAMP_FOOT = KICKER.ramp + KICKER.table;

const downhill = (heading: number): number => Math.abs(Math.cos(heading));

export const rampFoot = (kicker: Kicker): number =>
  RAMP_FOOT * downhill(kicker.heading);

export const trickStart = (kicker: Kicker): number =>
  kicker.lip - rampFoot(kicker) - KICKER.approach;

export const trickEnd = (kicker: Kicker): number =>
  kicker.lip + kicker.air + KICKER.land;

export const airRange = (kicker: Kicker): Range => ({
  end: kicker.lip + kicker.air,
  start: kicker.lip,
});

type Landing = Readonly<{ y: number; scale: number; strength: number }>;

export const landingAt = (
  kickers: ReadonlyArray<Kicker>,
  y: number
): Landing | undefined => {
  const kicker = kickers.find(
    (item) => y > airRange(item).end && y < trickEnd(item)
  );

  if (kicker === undefined) {
    return undefined;
  }

  const start = airRange(kicker).end;
  const progress = (y - start) / KICKER.land;

  return {
    scale: 0.45 + 1.25 * Math.sqrt(progress),
    strength: Math.sin(Math.PI * Math.sqrt(progress)) ** 2,
    y: start,
  };
};

export const trickAt = (kicker: Kicker, y: number): Trick => {
  if (y <= trickStart(kicker) || y >= trickEnd(kicker)) {
    return NO_TRICK;
  }

  const { air, lip, trick } = kicker;
  const land = lip + air;
  const u = clamp01((y - lip) / air);
  const airborne = y > lip && y < land ? 4 * u * (1 - u) : 0;
  const top = KICKER.table * downhill(kicker.heading);
  const foot = rampFoot(kicker);
  const onRamp = clamp01((y - (lip - foot)) / (foot - top)) ** 2;
  const ramp = y <= lip ? onRamp : 1 - u;
  const turn = Math.min(1, smootherstep(u));

  const grab = bump(lip + air * TRICK.grab.from, lip + air * TRICK.grab.to, y);

  return {
    airborne,
    crouch:
      TRICK.load * bump(trickStart(kicker), lip - top, y) -
      TRICK.pop * bump(lip - top - KICKER.approach / 2, lip + air * 0.3, y) +
      TRICK.land * bump(land - air * 0.1, trickEnd(kicker), y),
    flip: TURN * trick.flips * turn,
    grab,
    kind: trick.grab,
    lift: TRICK.rampLift * ramp + TRICK.lift * airborne,
    spin: TURN * trick.spins * turn,
    tuck: trick.flips > 0 ? bump(lip, land, y) : 0,
  };
};

export const trickOn = (kickers: ReadonlyArray<Kicker>, y: number): Trick => {
  const kicker = kickers.find(
    (candidate) => y > trickStart(candidate) && y < trickEnd(candidate)
  );

  return kicker === undefined ? NO_TRICK : trickAt(kicker, y);
};

export const placeKickers = (
  course: Course,
  range: Range
): ReadonlyArray<Kicker> => {
  const earliest = range.start + KICKER.lead;

  return crossings(course)
    .flatMap((crossing) => {
      const span = crossing.end - crossing.start;
      const middle = (crossing.start + crossing.end) / 2 + span * KICKER.shift;
      const straight = span * KICKER.straight;

      const centre = (foot: number) => {
        const air = Math.min(KICKER.maxAir, straight - foot);

        return { air, lip: middle - air / 2 + foot / 2 };
      };

      const guess = centre(RAMP_FOOT * downhill(headingAt(course, middle)));
      const foot = RAMP_FOOT * downhill(headingAt(course, guess.lip));
      const { air, lip } = centre(foot);
      const heading = headingAt(course, lip);

      const kicker = {
        air,
        heading,
        lip,
        x: xAt(course, lip),
      };

      return air >= KICKER.minAir &&
        lip - foot - KICKER.approach >= earliest &&
        lip + air + KICKER.land <= range.end
        ? [kicker]
        : [];
    })
    .flatMap((kicker, index) => {
      const trick = TRICKS[index % TRICKS.length];

      return trick === undefined ? [] : [{ ...kicker, trick }];
    });
};

export const kickerCenter = (kicker: Kicker): Point => ({
  x: kicker.x - (Math.sin(kicker.heading) * RAMP_FOOT) / 2,
  y: kicker.lip - (Math.cos(kicker.heading) * RAMP_FOOT) / 2,
});

export type Rect = Readonly<{
  left: number;
  top: number;
  right: number;
  bottom: number;
}>;

export type SceneryKind = "rock" | "mountain" | "tree";

export type Scenery = Readonly<{
  kind: SceneryKind;
  x: number;
  y: number;
  size: number;
  height: number;
  heading: number;
  seed: number;
}>;

export const SCENERY = {
  clearance: 60,
  edge: 24,
  keep: 0.45,
  kicker: 90,
  margin: 20,
  mountain: { height: 0.85, max: 160, min: 80, share: 0.25 },
  rock: { height: 0.4, max: 34, min: 14 },
  tree: { height: 1.3, max: 56, min: 30, share: 0.5 },
  spacing: 110,
} as const;

export const TERRAIN_CAMERA = { height: 0.8 } as const;

export const GROW = { from: 0.15, to: 0.8 } as const;

export const grow = (tilt: number): number => {
  const t = Math.min(
    1,
    Math.max(0, (tilt - GROW.from) / (GROW.to - GROW.from))
  );

  return t * t * (3 - 2 * t);
};

export const HERO_CLEAR = { below: 60, half: 0.22, side: 0.5 } as const;

export const dropCorridor = (
  from: Readonly<{ x: number; y: number; size: number }>,
  to: Point
): Rect => ({
  bottom: Math.max(from.y, to.y) + HERO_CLEAR.below,
  left: Math.min(from.x, to.x) - from.size * HERO_CLEAR.half,
  right: Math.max(from.x, to.x) + from.size * HERO_CLEAR.half,
  top: Math.min(from.y - from.size * HERO_CLEAR.side, to.y),
});

const PATH_STEP = 6;

export const random = (seed: number): number => {
  let value = Math.imul(seed ^ 0x9e3779b9, 0x85ebca6b);

  value = Math.imul(value ^ (value >>> 13), 0xc2b2ae35);
  value ^= value >>> 16;

  return (value >>> 0) / 4_294_967_296;
};

const cellSeed = (col: number, row: number, salt: number): number =>
  Math.imul(col + 1, 73_856_093) ^ Math.imul(row + 1, 19_349_663) ^ salt;

export const lineDistance = (
  course: Course,
  point: Point,
  reach: number
): number => {
  const steps = Math.max(1, Math.ceil((reach * 2) / PATH_STEP));

  return Math.min(
    ...Array.from({ length: steps + 1 }, (_, step) => {
      const y = point.y - reach + (reach * 2 * step) / steps;

      return Math.hypot(point.x - xAt(course, y), point.y - y);
    })
  );
};

const touches = (item: Scenery, rect: Rect, pad: number): boolean =>
  item.x + item.size + pad > rect.left &&
  item.x - item.size - pad < rect.right &&
  item.y + item.size + pad > rect.top &&
  item.y - item.size - pad < rect.bottom;

export const sceneryFits = (
  course: Course,
  blocked: ReadonlyArray<Rect>,
  kickers: ReadonlyArray<Kicker>,
  item: Scenery
): boolean =>
  item.x - item.size >= SCENERY.edge &&
  item.x + item.size <= course.width - SCENERY.edge &&
  lineDistance(course, item, item.size + SCENERY.clearance) >=
    item.size + SCENERY.clearance &&
  blocked.every((rect) => !touches(item, rect, SCENERY.margin + item.height)) &&
  kickers.every(
    (kicker) =>
      Math.hypot(
        item.x - kickerCenter(kicker).x,
        item.y - kickerCenter(kicker).y
      ) >=
      item.size + SCENERY.kicker
  );

const LINE_REACH = 280;

const KINDS: ReadonlyArray<SceneryKind> = ["mountain", "tree", "rock"];

type Room = Readonly<{
  line: number;
  edge: number;
  panel: number;
  kicker: number;
}>;

const measureRoom = (
  course: Course,
  blocked: ReadonlyArray<Rect>,
  kickers: ReadonlyArray<Kicker>,
  point: Point
): Room => {
  const centers = kickers.map(kickerCenter);

  return {
    edge: Math.min(
      point.x - SCENERY.edge,
      course.width - SCENERY.edge - point.x
    ),
    kicker: Math.min(
      Number.POSITIVE_INFINITY,
      ...centers.map(
        (center) =>
          Math.hypot(point.x - center.x, point.y - center.y) - SCENERY.kicker
      )
    ),
    line: lineDistance(course, point, LINE_REACH) - SCENERY.clearance,
    panel: Math.min(
      Number.POSITIVE_INFINITY,
      ...blocked.map(
        (rect) =>
          Math.max(
            rect.left - point.x,
            point.x - rect.right,
            rect.top - point.y,
            point.y - rect.bottom
          ) - SCENERY.margin
      )
    ),
  };
};

const roomFor = (room: Room, kind: SceneryKind): number =>
  Math.min(
    room.edge,
    room.line,
    room.kicker,
    room.panel / (1 + SCENERY[kind].height)
  );

export const placeScenery = (
  course: Course,
  blocked: ReadonlyArray<Rect>,
  span: Range,
  kickers: ReadonlyArray<Kicker>
): ReadonlyArray<Scenery> => {
  const cols = Math.floor(course.width / SCENERY.spacing);
  const firstRow = Math.ceil(span.start / SCENERY.spacing);
  const lastRow = Math.floor(span.end / SCENERY.spacing);

  return Array.from(
    { length: Math.max(0, lastRow - firstRow + 1) },
    (_, index) => firstRow + index
  )
    .flatMap((row) =>
      Array.from({ length: cols }, (_, col): ReadonlyArray<Scenery> => {
        const roll = (salt: number): number => random(cellSeed(col, row, salt));

        const point = {
          x: (col + 0.15 + roll(6) * 0.7) * SCENERY.spacing,
          y: (row + 0.15 + roll(7) * 0.7) * SCENERY.spacing,
        };

        if (
          roll(1) >= SCENERY.keep ||
          point.y < span.start ||
          point.y > span.end
        ) {
          return [];
        }

        const wanted: SceneryKind =
          roll(2) < SCENERY.mountain.share
            ? "mountain"
            : roll(2) < SCENERY.mountain.share + SCENERY.tree.share
              ? "tree"
              : "rock";

        const room = measureRoom(course, blocked, kickers, point);

        const kind = KINDS.slice(KINDS.indexOf(wanted)).find(
          (candidate) => roomFor(room, candidate) >= SCENERY[candidate].min
        );

        if (kind === undefined) {
          return [];
        }

        const spec = SCENERY[kind];

        const size =
          Math.min(spec.max, roomFor(room, kind)) * (0.85 + roll(3) * 0.15);

        const item: Scenery = {
          heading: roll(4) * Math.PI * 2,
          height: Math.max(spec.min, size) * spec.height,
          kind,
          seed: cellSeed(col, row, 5),
          size: Math.max(spec.min, size),
          x: point.x,
          y: point.y,
        };

        return sceneryFits(course, blocked, kickers, item) ? [item] : [];
      })
    )
    .flat()
    .toSorted((a, b) => b.size - a.size)
    .reduce<Array<Scenery>>((kept, item) => {
      if (
        kept.every(
          (other) =>
            Math.hypot(other.x - item.x, other.y - item.y) >=
            other.size + item.size
        )
      ) {
        kept.push(item);
      }

      return kept;
    }, []);
};
