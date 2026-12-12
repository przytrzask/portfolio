import * as fc from "fast-check";
import { describe, expect, test } from "vitest";

import { runFrame } from "../src/rider/drop-in.ts";
import {
  airRange,
  dropCorridor,
  grow,
  KICKER,
  type Kicker,
  kickerCenter,
  landingAt,
  lineDistance,
  placeScenery,
  type Rect,
  rampFoot,
  SCENERY,
  NO_TRICK,
  placeKickers,
  type Trick,
  trickAt,
  trickOn,
  TRICKS,
  trickEnd,
  trickStart,
  TURN,
} from "../src/rider/features.ts";
import {
  type Course,
  crossings,
  type Side,
  type Zone,
} from "../src/rider/path.ts";

const course = fc
  .record({
    gap: fc.integer({ max: 120, min: 40 }),
    heights: fc.array(fc.integer({ max: 1400, min: 400 }), {
      maxLength: 8,
      minLength: 2,
    }),
    width: fc.integer({ max: 2560, min: 760 }),
  })
  .map(({ gap, heights, width }): Course => {
    const zones = heights.reduce<Array<Zone>>((built, height, index) => {
      const top = (built.at(-1)?.bottom ?? -gap) + gap;
      const side: Side = index % 2 === 0 ? "left" : "right";

      built.push({ bottom: top + height, side, top });

      return built;
    }, []);

    return { width, zones };
  });

const placed = course.chain((subject) => {
  const bottom = subject.zones.at(-1)?.bottom ?? 0;

  return fc.record({
    course: fc.constant(subject),
    range: fc.record({
      end: fc.constant(bottom),
      start: fc.integer({ max: 600, min: 0 }),
    }),
  });
});

const kicker: fc.Arbitrary<Kicker> = fc.record({
  air: fc.integer({ max: KICKER.maxAir, min: KICKER.minAir }),
  heading: fc.double({ max: 0.6, min: -0.6, noNaN: true }),
  lip: fc.integer({ max: 4000, min: 0 }),
  trick: fc.constantFrom(...TRICKS),
  x: fc.integer({ max: 2000, min: 0 }),
});

test("powder expands from touchdown and clears by the end of landing", () => {
  fc.assert(
    fc.property(
      kicker,
      fc.integer({ min: 1, max: KICKER.land - 1 }),
      (item, offset) => {
        const start = airRange(item).end;
        const cloud = landingAt([item], start + offset);

        expect(landingAt([item], start)).toBeUndefined();
        expect(landingAt([item], trickEnd(item))).toBeUndefined();
        expect(cloud?.y).toBe(start);
        expect(cloud?.strength).toBeGreaterThan(0);
        expect(cloud?.strength).toBeLessThanOrEqual(1);
        expect(cloud?.scale).toBeGreaterThan(
          landingAt([item], start + offset / 2)?.scale ?? 0
        );
      }
    )
  );
});

const fields = ["lift", "airborne", "crouch", "grab", "tuck"] as const;

const turnDistance = (a: number, b: number): number => {
  const d = Math.abs(a - b) % TURN;

  return Math.min(d, TURN - d);
};

const close = (a: Trick, b: Trick, tolerance: number): boolean =>
  fields.every((field) => Math.abs(a[field] - b[field]) <= tolerance) &&
  turnDistance(a.spin, b.spin) <= tolerance &&
  turnDistance(a.flip, b.flip) <= tolerance;

describe("placeKickers", () => {
  test("puts each ramp and its air inside one crossing, so the rider flies across the gap", () => {
    fc.assert(
      fc.property(placed, ({ course: subject, range }) => {
        for (const found of placeKickers(subject, range)) {
          const from = found.lip - rampFoot(found);
          const to = found.lip + found.air;

          expect(
            crossings(subject).some(
              (crossing) => from >= crossing.start && to <= crossing.end
            )
          ).toBe(true);
          expect(trickStart(found)).toBeGreaterThanOrEqual(
            range.start + KICKER.lead
          );
          expect(trickEnd(found)).toBeLessThanOrEqual(range.end);
          expect(found.air).toBeGreaterThanOrEqual(KICKER.minAir);
          expect(found.air).toBeLessThanOrEqual(KICKER.maxAir);
        }
      })
    );
  });

  test("sets the ramp and the air a little past the crossing's middle, out in the gap", () => {
    fc.assert(
      fc.property(placed, ({ course: subject, range }) => {
        for (const found of placeKickers(subject, range)) {
          const crossing = crossings(subject).find(
            (candidate) =>
              found.lip > candidate.start && found.lip < candidate.end
          );

          const span = (crossing?.end ?? 0) - (crossing?.start ?? 0);
          const before = found.lip - rampFoot(found) - (crossing?.start ?? 0);
          const after = (crossing?.end ?? 0) - (found.lip + found.air);

          expect(crossing).toBeDefined();
          expect(before - after).toBeGreaterThan(0);
          expect(
            Math.abs(before - after - 2 * span * KICKER.shift)
          ).toBeLessThanOrEqual(span * 0.05);
        }
      })
    );
  });

  test("cycles through the tricks in run order, never overlapping", () => {
    fc.assert(
      fc.property(placed, ({ course: subject, range }) => {
        const found = placeKickers(subject, range);

        expect(found.map((item) => item.trick)).toEqual(
          found.map((_, index) => TRICKS[index % TRICKS.length])
        );
        found.slice(1).forEach((item, index) => {
          const before = found[index];

          expect(before).toBeDefined();
          expect(trickStart(item)).toBeGreaterThanOrEqual(
            before === undefined ? 0 : trickEnd(before)
          );
        });
      })
    );
  });

  test("puts a kicker on every crossing of a long page, airing every trick", () => {
    const zones: ReadonlyArray<Zone> = [0, 1, 2, 3, 4, 5, 6, 7].map(
      (index) => ({
        bottom: index * 600 + 540,
        side: index % 2 === 0 ? "left" : "right",
        top: index * 600,
      })
    );

    const subject = { width: 1440, zones };
    const found = placeKickers(subject, { end: 4800, start: 700 });

    expect(found.length).toBeGreaterThan(TRICKS.length);
    expect(new Set(found.map((item) => item.trick))).toEqual(new Set(TRICKS));

    for (const item of found) {
      expect(Math.abs(item.heading)).toBeGreaterThan(0.8);
    }
  });
});

describe("trickAt", () => {
  test("is no trick at and beyond its edges", () => {
    fc.assert(
      fc.property(
        kicker,
        fc.double({ max: 2000, min: 0, noNaN: true }),
        (subject, beyond) => {
          expect(trickAt(subject, trickStart(subject))).toEqual(NO_TRICK);
          expect(trickAt(subject, trickEnd(subject))).toEqual(NO_TRICK);
          expect(trickAt(subject, trickStart(subject) - beyond)).toEqual(
            NO_TRICK
          );
          expect(trickAt(subject, trickEnd(subject) + beyond)).toEqual(
            NO_TRICK
          );
        }
      )
    );
  });

  test("never jumps between nearby scroll positions", () => {
    fc.assert(
      fc.property(
        kicker,
        fc.double({ max: 1, min: 0, noNaN: true }),
        (subject, at) => {
          const y =
            trickStart(subject) +
            (trickEnd(subject) - trickStart(subject)) * at;

          expect(
            close(trickAt(subject, y), trickAt(subject, y + 0.25), 0.05)
          ).toBe(true);
        }
      )
    );
  });

  test("is airborne only over the air, and lands after whole spins and flips", () => {
    fc.assert(
      fc.property(
        kicker,
        fc.double({ max: 1, min: 0, noNaN: true }),
        (subject, at) => {
          const air = airRange(subject);

          const y =
            trickStart(subject) +
            (trickEnd(subject) - trickStart(subject)) * at;

          const trick = trickAt(subject, y);
          const flying = y > air.start && y < air.end;

          expect(trick.airborne > 0).toBe(flying);
          expect(trick.lift).toBeGreaterThanOrEqual(0);

          if (y <= air.start) {
            expect(trick.spin).toBe(0);
            expect(trick.flip).toBe(0);
          }

          if (y >= air.end && y < trickEnd(subject)) {
            expect(trick.spin).toBeCloseTo(TURN * subject.trick.spins, 9);
            expect(trick.flip).toBeCloseTo(TURN * subject.trick.flips, 9);
          }

          expect(trick.grab).toBeGreaterThanOrEqual(0);
          expect(trick.grab).toBeLessThanOrEqual(1);

          if (trick.grab > 0) {
            expect(flying).toBe(true);
            expect(trick.kind).toBe(subject.trick.grab);
          }

          expect(trick.tuck > 0).toBe(subject.trick.flips > 0 && flying);
        }
      )
    );
  });

  test("spins and flips one way only", () => {
    fc.assert(
      fc.property(
        kicker,
        fc.double({ max: 1, min: 0, noNaN: true }),
        (subject, at) => {
          const air = airRange(subject);
          const y = air.start + (air.end - air.start) * at;

          expect(trickAt(subject, y + 0.5).spin).toBeGreaterThanOrEqual(
            trickAt(subject, y).spin
          );
          expect(trickAt(subject, y + 0.5).flip).toBeGreaterThanOrEqual(
            trickAt(subject, y).flip
          );
        }
      )
    );
  });
});

describe("trickOn", () => {
  test("is the trick of the kicker the rider is on, and no trick between kickers", () => {
    fc.assert(
      fc.property(
        placed,
        fc.double({ max: 1, min: 0, noNaN: true }),
        ({ course: subject, range }, at) => {
          const found = placeKickers(subject, range);
          const y = range.start + (range.end - range.start) * at;

          const on = found.find(
            (item) => y > trickStart(item) && y < trickEnd(item)
          );

          expect(trickOn(found, y)).toEqual(
            on === undefined ? NO_TRICK : trickAt(on, y)
          );
        }
      )
    );
  });
});

describe("runFrame with a trick", () => {
  test("is the plain run frame when there is no trick", () => {
    fc.assert(
      fc.property(
        fc.record({
          heading: fc.double({ max: 1.4, min: -1.4, noNaN: true }),
          plant: fc.double({ max: 1, min: -1, noNaN: true }),
          turn: fc.double({ max: 0.03, min: -0.03, noNaN: true }),
          x: fc.integer({ max: 2000, min: 0 }),
          y: fc.integer({ max: 2000, min: 0 }),
        }),
        (rider) => {
          expect(runFrame(rider, NO_TRICK)).toEqual(runFrame(rider));
        }
      )
    );
  });

  test("adds the spin to the yaw and grows the rider in the air", () => {
    const rider = { heading: 0.2, plant: 0, turn: 0.002, x: 300, y: 300 };

    const subject: Kicker = {
      air: 200,
      heading: 0,
      lip: 1000,
      trick: { flips: 0, grab: "safety", spins: 1 },
      x: 300,
    };

    const trick = trickAt(subject, 1100);
    const frame = runFrame(rider, trick);

    expect(frame.yaw).toBeCloseTo(rider.heading + trick.spin, 9);
    expect(frame.box.size).toBeGreaterThan(runFrame(rider).box.size);
    expect(Math.abs(frame.roll)).toBeLessThan(Math.abs(runFrame(rider).roll));
  });

  test("flips the body and folds into the grab at the top of a backflip", () => {
    const rider = { heading: 0, plant: 0, turn: 0, x: 300, y: 300 };

    const subject: Kicker = {
      air: 200,
      heading: 0,
      lip: 1000,
      trick: { flips: 1, grab: "mute", spins: 0 },
      x: 300,
    };

    const frame = runFrame(rider, trickAt(subject, 1100));

    expect(frame.flip).toBeGreaterThan(0);
    expect(frame.flip).toBeLessThan(TURN);
    expect(frame.yaw).toBe(rider.heading);
    expect(frame.pose.fold).toBeCloseTo(1, 9);
    expect(frame.tilt).toBeGreaterThan(0);
  });
});

const panels = (subject: Course): ReadonlyArray<Rect> =>
  subject.zones.map((zone) =>
    zone.side === "left"
      ? {
          bottom: zone.bottom,
          left: 0,
          right: subject.width * 0.45,
          top: zone.top,
        }
      : {
          bottom: zone.bottom,
          left: subject.width * 0.55,
          right: subject.width,
          top: zone.top,
        }
  );

describe("placeScenery", () => {
  const scene = placed.map(({ course: subject, range }) => {
    const found = placeKickers(subject, range);
    const blocked = panels(subject);

    return {
      blocked,
      course: subject,
      kickers: found,
      range,
      scenery: placeScenery(subject, blocked, range, found),
    };
  });

  test("keeps every rock and mountain off the line, the panels and the kickers", () => {
    fc.assert(
      fc.property(
        scene,
        ({ blocked, course: subject, kickers: found, range, scenery }) => {
          for (const item of scenery) {
            const reach = item.size + SCENERY.clearance;

            expect(lineDistance(subject, item, reach)).toBeGreaterThanOrEqual(
              reach
            );
            expect(item.x - item.size).toBeGreaterThanOrEqual(SCENERY.edge);
            expect(item.x + item.size).toBeLessThanOrEqual(
              subject.width - SCENERY.edge
            );
            expect(item.y).toBeGreaterThanOrEqual(range.start);
            expect(item.y).toBeLessThanOrEqual(range.end);

            for (const rect of blocked) {
              const pad = item.size + SCENERY.margin + item.height;

              expect(
                item.x + pad <= rect.left ||
                  item.x - pad >= rect.right ||
                  item.y + pad <= rect.top ||
                  item.y - pad >= rect.bottom
              ).toBe(true);
            }

            for (const center of found.map(kickerCenter)) {
              expect(
                Math.hypot(item.x - center.x, item.y - center.y)
              ).toBeGreaterThanOrEqual(item.size + SCENERY.kicker);
            }
          }
        }
      ),
      { numRuns: 60 }
    );
  });

  test("never stacks two pieces on each other", () => {
    fc.assert(
      fc.property(scene, ({ scenery }) => {
        scenery.forEach((item, index) => {
          scenery.slice(index + 1).forEach((other) => {
            expect(
              Math.hypot(item.x - other.x, item.y - other.y)
            ).toBeGreaterThanOrEqual(item.size + other.size);
          });
        });
      }),
      { numRuns: 60 }
    );
  });

  test("lays out the same terrain every time", () => {
    fc.assert(
      fc.property(
        scene,
        ({ blocked, course: subject, kickers: found, range, scenery }) => {
          expect(placeScenery(subject, blocked, range, found)).toEqual(scenery);
        }
      ),
      { numRuns: 20 }
    );
  });

  test("scatters rocks, mountains and trees on a real page", () => {
    const zones: ReadonlyArray<Zone> = [0, 1, 2, 3, 4, 5].map((index) => ({
      bottom: index * 600 + 540,
      side: index % 2 === 0 ? "left" : "right",
      top: index * 600,
    }));

    const subject = { width: 1440, zones };
    const range = { end: 3600, start: 700 };

    const scenery = placeScenery(
      subject,
      panels(subject),
      range,
      placeKickers(subject, range)
    );

    expect(scenery.some((item) => item.kind === "rock")).toBe(true);
    expect(scenery.some((item) => item.kind === "mountain")).toBe(true);
    expect(scenery.some((item) => item.kind === "tree")).toBe(true);
  });
});

describe("grow", () => {
  test("keeps the hero terrain flat at the horizon and full size once the camera looks down", () => {
    expect(grow(0)).toBe(0);
    expect(grow(1)).toBe(1);

    fc.assert(
      fc.property(
        fc.double({ max: 1, min: 0, noNaN: true }),
        fc.double({ max: 1, min: 0, noNaN: true }),
        (a, b) => {
          const [low, high] = a <= b ? [a, b] : [b, a];

          expect(grow(low)).toBeLessThanOrEqual(grow(high));
          expect(grow(low)).toBeGreaterThanOrEqual(0);
          expect(grow(high)).toBeLessThanOrEqual(1);
        }
      )
    );
  });
});

describe("dropCorridor", () => {
  test("covers the skier's hero box and the run's first point", () => {
    fc.assert(
      fc.property(
        fc.record({
          size: fc.integer({ max: 1000, min: 200 }),
          x: fc.integer({ max: 2000, min: 0 }),
          y: fc.integer({ max: 1000, min: 0 }),
        }),
        fc.record({
          x: fc.integer({ max: 2000, min: 0 }),
          y: fc.integer({ max: 2000, min: 0 }),
        }),
        (from, to) => {
          const rect = dropCorridor(from, to);

          for (const point of [from, to]) {
            expect(point.x).toBeGreaterThanOrEqual(rect.left);
            expect(point.x).toBeLessThanOrEqual(rect.right);
            expect(point.y).toBeGreaterThanOrEqual(rect.top);
            expect(point.y).toBeLessThanOrEqual(rect.bottom);
          }
        }
      )
    );
  });
});
