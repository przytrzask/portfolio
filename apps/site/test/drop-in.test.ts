import * as fc from "fast-check";
import { describe, expect, test } from "vitest";

import {
  type Box,
  CARVE_CROUCH,
  dropDistance,
  dropIn,
  handoffScroll,
  heroBox,
  inDropIn,
  RIDER_SIZE,
  ROLL,
  rollAt,
  RUN_POSE,
  runFrame,
  runPose,
  type Start,
  type Viewport,
} from "../src/rider/drop-in.ts";
import {
  HERO_CAMERA,
  HERO_POSE,
  PARTS,
  premix,
  SNOW,
  XRAY,
  XRAY_LINE,
} from "../src/rider/skier-view.ts";

const viewport = fc.record({
  height: fc.integer({ max: 2160, min: 400 }),
  width: fc.integer({ max: 3840, min: 760 }),
});

const unsigned = (range: Readonly<{ min: number; max: number }>) =>
  fc.double({ ...range, noNaN: true }).map((value) => value + 0);

const stage = viewport.chain((subject) =>
  fc.record({
    to: fc.record({
      x: unsigned({ max: subject.width, min: 0 }),
      y: unsigned({ max: subject.height, min: 0 }),
      heading: unsigned({ max: 1.4, min: -1.4 }),
    }),
    viewport: fc.constant(subject),
  })
);

const scrolls = fc
  .array(fc.double({ max: 3000, min: -100, noNaN: true }), {
    maxLength: 30,
    minLength: 2,
  })
  .map((values) => values.toSorted((a, b) => a - b));

const at = (
  scrollY: number,
  subject: Readonly<{ viewport: Viewport; to: Start }>
) => dropIn(scrollY, subject.viewport, heroBox(subject.viewport), subject.to);

describe("dropIn", () => {
  test("t stays within 0…1 and never decreases as scroll increases", () => {
    fc.assert(
      fc.property(stage, scrolls, (subject, ys) => {
        const ts = ys.map((y) => at(y, subject).t);

        ts.forEach((t, index) => {
          expect(t).toBeGreaterThanOrEqual(0);
          expect(t).toBeLessThanOrEqual(1);
          expect(t).toBeGreaterThanOrEqual(ts[index - 1] ?? 0);
        });
      })
    );
  });

  test("starts on the static picture, in its pose, at scroll 0", () => {
    fc.assert(
      fc.property(stage, (subject) => {
        const frame = at(0, subject);

        expect(frame.t).toBe(0);
        expect(frame.box).toEqual(heroBox(subject.viewport));
        expect(frame.pose).toEqual(HERO_POSE);
        expect(frame.yaw).toBe(HERO_CAMERA.yaw);
        expect(frame.roll).toBeCloseTo(0);
        expect(frame.camera).toBe(0);
        PARTS.forEach((part) => {
          expect(frame.fade[part]).toBe(0);
        });
      })
    );
  });

  test("ends at the rider's start point and heading, rider sized, solid and top-down", () => {
    fc.assert(
      fc.property(
        stage,
        fc.double({ max: 2, min: 1, noNaN: true }),
        (subject, screens) => {
          const frame = at(dropDistance(subject.viewport) * screens, subject);

          const expected: Box = {
            size: RIDER_SIZE,
            x: subject.to.x,
            y: subject.to.y,
          };

          expect(frame.t).toBe(1);
          expect(frame.box).toEqual(expected);
          expect(frame.pose).toEqual(runPose(subject.to.heading));
          expect(frame.roll).toBe(rollAt(subject.to.heading));
          expect(frame.camera).toBe(1);
          expect(frame.yaw).toBe(subject.to.heading);
          PARTS.forEach((part) => {
            expect(frame.fade[part]).toBe(1);
          });
        }
      )
    );
  });

  test("its last frame is the run's first frame, so nothing jumps at the handoff", () => {
    fc.assert(
      fc.property(
        stage,
        fc.double({ max: 2, min: 1, noNaN: true }),
        (subject, screens) => {
          expect(at(dropDistance(subject.viewport) * screens, subject)).toEqual(
            runFrame(subject.to)
          );
        }
      )
    );
  });

  test("the run pose crouches deeper the harder the skier turns, and leans into the turn", () => {
    fc.assert(
      fc.property(
        fc.double({ max: 1.5, min: -1.5, noNaN: true }),
        fc.double({ max: 1.5, min: -1.5, noNaN: true }),
        (a, b) => {
          const [soft, hard] = Math.abs(a) <= Math.abs(b) ? [a, b] : [b, a];
          const pose = runPose(hard);

          expect(pose.crouch).toBeGreaterThanOrEqual(
            RUN_POSE.crouch - CARVE_CROUCH.depth
          );
          expect(pose.crouch).toBeLessThanOrEqual(RUN_POSE.crouch);
          expect(pose.crouch).toBeGreaterThanOrEqual(runPose(soft).crouch);
          expect(pose.arms).toBe(RUN_POSE.arms);
          expect(pose.lean).toBe(RUN_POSE.lean);
          expect(Math.abs(rollAt(hard))).toBeLessThanOrEqual(ROLL.max);
          expect(Math.abs(rollAt(hard))).toBeGreaterThanOrEqual(
            Math.abs(rollAt(soft))
          );
          expect(rollAt(hard) * hard).toBeLessThanOrEqual(0);
        }
      )
    );
  });

  test("size never increases with scroll", () => {
    fc.assert(
      fc.property(stage, scrolls, (subject, ys) => {
        const sizes = ys.map((y) => at(y, subject).box.size);

        sizes.slice(1).forEach((size, index) => {
          expect(size).toBeLessThanOrEqual((sizes[index] ?? size) + 1e-9);
        });
      })
    );
  });

  test("every part fades from x-ray to solid in rank order, skis first and poles last", () => {
    fc.assert(
      fc.property(stage, scrolls, (subject, ys) => {
        const frames = ys.map((y) => at(y, subject).fade);

        frames.forEach((fade, index) => {
          PARTS.forEach((part, rank) => {
            const value = fade[part];
            const before = frames[index - 1]?.[part] ?? 0;
            const lower = PARTS[rank - 1];

            expect(value).toBeGreaterThanOrEqual(0);
            expect(value).toBeLessThanOrEqual(1);
            expect(value).toBeGreaterThanOrEqual(before);

            if (lower !== undefined) {
              expect(fade[lower]).toBeGreaterThanOrEqual(value);
            }
          });
        });
      })
    );
  });

  test("the drop-in covers the first 0.45 screens of scroll", () => {
    fc.assert(
      fc.property(viewport, (subject) => {
        const drop = subject.height * 0.45;

        expect(dropDistance(subject)).toBeCloseTo(drop);
        expect(inDropIn(drop - 1.25, subject)).toBe(true);
        expect(inDropIn(drop, subject)).toBe(false);
      })
    );
  });

  test("the last live frame before the handoff sits within half a pixel of the rider start", () => {
    fc.assert(
      fc.property(stage, (subject) => {
        const { box } = at(handoffScroll(subject.viewport), subject);

        expect(Math.abs(box.x - subject.to.x)).toBeLessThan(0.5);
        expect(Math.abs(box.y - subject.to.y)).toBeLessThan(0.5);
        expect(Math.abs(box.size - RIDER_SIZE)).toBeLessThan(0.5);
      })
    );
  });

  test("hands off on one threshold that no scroll position lands on", () => {
    fc.assert(
      fc.property(
        viewport,
        fc.integer({ max: 20000, min: 0 }),
        fc.constantFrom(1, 2, 3),
        (subject, steps, ratio) => {
          const scrollY = steps / ratio;
          const threshold = handoffScroll(subject);

          expect(scrollY).not.toBe(threshold);
          expect(inDropIn(scrollY, subject)).toBe(scrollY < threshold);
        }
      )
    );
  });

  test("holding the scroll still gives the same frame, so a still page needs no redraw", () => {
    fc.assert(
      fc.property(
        stage,
        fc.double({ max: 2000, min: 0, noNaN: true }),
        (subject, scrollY) => {
          expect(at(scrollY, subject)).toEqual(at(scrollY, subject));
        }
      )
    );
  });
});

describe("x-ray line colour", () => {
  test("is the SVG's ink at its opacity, flattened onto snow", () => {
    expect(XRAY_LINE).toBe(premix(XRAY.color, SNOW, XRAY.opacity));
    expect(XRAY_LINE).toBe("#66707e");
    expect(premix(XRAY.color, SNOW, 1)).toBe(XRAY.color);
    expect(premix(XRAY.color, SNOW, 0)).toBe(SNOW);
  });
});
