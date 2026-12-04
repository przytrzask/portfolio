import * as fc from "fast-check";
import { describe, expect, test } from "vitest";

import {
  type Box,
  CARVE_CROUCH,
  dropDistance,
  DROP_FLIP,
  dropFlip,
  dropIn,
  dropTuck,
  easeGaze,
  GAZE,
  type Gaze,
  gazeAt,
  gazeSettled,
  handoffScroll,
  heroBox,
  inDropIn,
  NO_GAZE,
  RIDER_SIZE,
  ROLL,
  poleFor,
  rollAt,
  RUN_POSE,
  runFrame,
  runPose,
  type Start,
  TWIST,
  twistAt,
  type Viewport,
  withGaze,
} from "../src/rider/drop-in.ts";
import { HERO_CAMERA, HERO_POSE } from "../src/rider/skier-view.ts";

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
      plant: unsigned({ max: 1, min: -1 }),
      turn: unsigned({ max: 0.03, min: -0.03 }),
    }),
    viewport: fc.constant(subject),
  })
);

const carving = (turn: number): Start => ({
  heading: 0,
  plant: 0,
  turn,
  x: 0,
  y: 0,
});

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
      })
    );
  });

  test("ends at the rider's start point and heading, rider sized and top-down", () => {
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
          expect(frame.pose).toEqual(runPose(subject.to));
          expect(frame.roll).toBe(rollAt(subject.to.turn));
          expect(frame.twist).toBe(twistAt(subject.to.heading));
          expect(frame.camera).toBe(1);
          expect(frame.yaw).toBe(subject.to.heading);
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
        fc.double({ max: 0.03, min: -0.03, noNaN: true }),
        fc.double({ max: 0.03, min: -0.03, noNaN: true }),
        (a, b) => {
          const [soft, hard] = Math.abs(a) <= Math.abs(b) ? [a, b] : [b, a];
          const pose = runPose(carving(hard));

          expect(pose.crouch).toBeGreaterThanOrEqual(
            RUN_POSE.crouch - CARVE_CROUCH.depth
          );
          expect(pose.crouch).toBeLessThanOrEqual(RUN_POSE.crouch);
          expect(pose.crouch).toBeGreaterThanOrEqual(
            runPose(carving(soft)).crouch
          );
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

  test("rides with hands forward and wide, poles trailing", () => {
    const pose = runPose(carving(0));

    for (const arm of pose.arms) {
      expect(arm.swing).toBe(RUN_POSE.swing);
      expect(arm.swing).toBeLessThan(0);
      expect(arm.spread).toBe(RUN_POSE.spread);
      expect(arm.pole).toBeCloseTo(
        poleFor(RUN_POSE.trail, pose.crouch, pose.lean, arm.swing),
        12
      );
    }
  });

  test("drives the inside hand forward through a turn", () => {
    fc.assert(
      fc.property(
        fc.double({ max: 0.03, min: 0.0005, noNaN: true }),
        fc.boolean(),
        (size, right) => {
          const turn = right ? size : -size;
          const [left, rightArm] = runPose(carving(turn)).arms;
          const [inside, outside] = right ? [rightArm, left] : [left, rightArm];

          expect(inside.swing).toBeLessThan(outside.swing);
        }
      )
    );
  });

  test("a pole plant reaches the inside hand forward and swings its pole tip down", () => {
    fc.assert(
      fc.property(
        fc.double({ max: 1, min: 0.05, noNaN: true }),
        fc.boolean(),
        (reach, right) => {
          const plant = right ? reach : -reach;
          const free = runPose(carving(0)).arms;
          const planted = runPose({ ...carving(0), plant }).arms;
          const side = right ? 1 : 0;
          const other = right ? 0 : 1;

          expect(planted[side]?.swing).toBeLessThan(free[side]?.swing ?? 0);
          expect(planted[side]?.pole).toBeLessThan(free[side]?.pole ?? 0);
          expect(planted[other]).toEqual(free[other]);
        }
      )
    );
  });

  test("keeps the shoulders turned down the fall line", () => {
    fc.assert(
      fc.property(
        fc.double({ max: 1.4, min: -1.4, noNaN: true }),
        (heading) => {
          expect(Math.abs(twistAt(heading))).toBeLessThanOrEqual(TWIST.max);
          expect(twistAt(heading) * heading).toBeLessThanOrEqual(0);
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

const unit = fc
  .double({ max: 1, min: -1, noNaN: true })
  .map((value) => value + 0);

const gaze = fc.record({ x: unit, y: unit });

describe("frontflip drop", () => {
  const progress = fc.double({ max: 1, min: 0, noNaN: true });

  test("is upright at both ends, so the hero picture and the run's first frame stay exact", () => {
    expect(dropFlip(0)).toBe(0);
    expect(dropFlip(1)).toBe(0);
    expect(dropTuck(0)).toBe(0);
    expect(dropTuck(1)).toBe(0);
    expect(dropFlip(DROP_FLIP.from)).toBe(0);
    expect(dropFlip(DROP_FLIP.to)).toBe(0);
  });

  test("turns forward only, one whole turn over the flip window", () => {
    fc.assert(
      fc.property(progress, progress, (a, b) => {
        const [early, late] = a <= b ? [a, b] : [b, a];

        if (late < DROP_FLIP.to) {
          expect(dropFlip(late)).toBeLessThanOrEqual(dropFlip(early));
        }

        expect(dropFlip(a)).toBeLessThanOrEqual(0);
        expect(dropFlip(a)).toBeGreaterThanOrEqual(-Math.PI * 2);
      })
    );
    expect(dropFlip(DROP_FLIP.to - 1e-9)).toBeCloseTo(-Math.PI * 2, 6);
  });

  test("tucks during the flip and opens up again", () => {
    fc.assert(
      fc.property(progress, (t) => {
        expect(dropTuck(t)).toBeGreaterThanOrEqual(0);
        expect(dropTuck(t)).toBeLessThanOrEqual(1);
        expect(dropTuck(t) > 0).toBe(t > DROP_FLIP.from && t < DROP_FLIP.to);
      })
    );
    expect(dropTuck((DROP_FLIP.from + DROP_FLIP.to) / 2)).toBeCloseTo(1, 9);
  });

  test("flips the drop-in frame while the skier drops", () => {
    fc.assert(
      fc.property(stage, scrolls, (subject, ys) => {
        for (const y of ys) {
          const frame = at(y, subject);

          expect(frame.flip).toBe(dropFlip(frame.t));
        }
      })
    );
  });
});

describe("gaze", () => {
  test("maps the pointer to -1…1 on each axis, 0 over the skier", () => {
    fc.assert(
      fc.property(
        viewport,
        fc.double({ max: 5000, min: -5000, noNaN: true }),
        fc.double({ max: 5000, min: -5000, noNaN: true }),
        (subject, x, y) => {
          const box = heroBox(subject);
          const value = gazeAt({ x, y }, box, subject);

          expect(Math.abs(value.x)).toBeLessThanOrEqual(1);
          expect(Math.abs(value.y)).toBeLessThanOrEqual(1);
          expect(gazeAt({ x: box.x, y: box.y }, box, subject)).toEqual(NO_GAZE);
        }
      )
    );
  });

  test("eases toward the target without overshooting, and settles", () => {
    fc.assert(
      fc.property(gaze, gaze, (from, target) => {
        const steps: Array<Gaze> = [from];

        while (
          !gazeSettled(steps.at(-1) ?? from, target) &&
          steps.length < 500
        ) {
          steps.push(easeGaze(steps.at(-1) ?? from, target));
        }

        expect(gazeSettled(steps.at(-1) ?? from, target)).toBe(true);
        steps.forEach((step, index) => {
          const before = steps[index - 1] ?? from;

          expect(Math.abs(step.x - target.x)).toBeLessThanOrEqual(
            Math.abs(before.x - target.x)
          );
          expect(Math.abs(step.y - target.y)).toBeLessThanOrEqual(
            Math.abs(before.y - target.y)
          );
        });
      })
    );
  });

  test("turns, twists and leans away from the pointer on the hero picture", () => {
    fc.assert(
      fc.property(stage, gaze, (subject, value) => {
        const frame = at(0, subject);
        const looked = withGaze(frame, value);

        expect(looked.yaw).toBeCloseTo(frame.yaw - value.x * GAZE.yaw);
        expect(looked.twist).toBeCloseTo(-value.x * GAZE.twist);
        expect(looked.pose.lean).toBeCloseTo(
          frame.pose.lean - value.y * GAZE.lean
        );

        if (Math.abs(value.x) > 0.01) {
          expect(Math.sign(looked.yaw - frame.yaw)).toBe(-Math.sign(value.x));
        }
      })
    );
  });

  test("changes nothing without a pointer, and nothing once the drop-in ends", () => {
    fc.assert(
      fc.property(
        stage,
        gaze,
        fc.double({ max: 2, min: 1, noNaN: true }),
        (subject, value, screens) => {
          const end = at(dropDistance(subject.viewport) * screens, subject);

          expect(withGaze(at(0, subject), NO_GAZE)).toEqual(at(0, subject));
          expect(withGaze(end, value)).toEqual(runFrame(subject.to));
        }
      )
    );
  });
});
