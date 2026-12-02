import * as fc from "fast-check";
import { describe, expect, test } from "vitest";

import { runFrame } from "../src/rider/drop-in.ts";
import {
  airRange,
  CELL,
  KICKER,
  type Kicker,
  kickerGrid,
  NO_TRICK,
  placeKicker,
  type Trick,
  trickAt,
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
  x: fc.integer({ max: 2000, min: 0 }),
});

const fields = ["lift", "airborne", "crouch", "arms"] as const;

const turnDistance = (a: number, b: number): number => {
  const d = Math.abs(a - b) % TURN;

  return Math.min(d, TURN - d);
};

const close = (a: Trick, b: Trick, tolerance: number): boolean =>
  fields.every((field) => Math.abs(a[field] - b[field]) <= tolerance) &&
  turnDistance(a.spin, b.spin) <= tolerance;

describe("placeKicker", () => {
  test("puts the ramp and the air on one zone's carve, clear of every crossing", () => {
    fc.assert(
      fc.property(placed, ({ course: subject, range }) => {
        const found = placeKicker(subject, range);

        if (found === undefined) {
          return;
        }

        const from = found.lip - KICKER.ramp - KICKER.table;
        const to = found.lip + found.air;

        expect(
          subject.zones.some((zone) => from >= zone.top && to <= zone.bottom)
        ).toBe(true);

        for (const crossing of crossings(subject)) {
          expect(
            to <= crossing.start + 1e-6 || from >= crossing.end - 1e-6
          ).toBe(true);
        }

        expect(trickStart(found)).toBeGreaterThanOrEqual(
          range.start + KICKER.lead
        );
        expect(trickEnd(found)).toBeLessThanOrEqual(range.end);
        expect(found.air).toBeGreaterThanOrEqual(KICKER.minAir);
        expect(found.air).toBeLessThanOrEqual(KICKER.maxAir);
      })
    );
  });

  test("finds a kicker on a page of tall zones", () => {
    const zones: ReadonlyArray<Zone> = [0, 1, 2, 3].map((index) => ({
      bottom: index * 600 + 540,
      side: index % 2 === 0 ? "left" : "right",
      top: index * 600,
    }));

    expect(
      placeKicker({ width: 1440, zones }, { end: 2400, start: 700 })
    ).toBeDefined();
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

  test("is airborne only over the air, and lands after one whole turn", () => {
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
          }

          if (y >= air.end && y < trickEnd(subject)) {
            expect(trick.spin).toBeCloseTo(TURN, 9);
          }
        }
      )
    );
  });

  test("spins one way only", () => {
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
    const rider = { heading: 0.2, x: 300, y: 300 };
    const subject: Kicker = { air: 200, heading: 0, lip: 1000, x: 300 };
    const trick = trickAt(subject, 1100);
    const frame = runFrame(rider, trick);

    expect(frame.yaw).toBeCloseTo(rider.heading + trick.spin, 9);
    expect(frame.box.size).toBeGreaterThan(runFrame(rider).box.size);
    expect(Math.abs(frame.roll)).toBeLessThan(Math.abs(runFrame(rider).roll));
  });
});

describe("kickerGrid", () => {
  const viewport = fc.record({
    height: fc.integer({ max: 2160, min: 400 }),
    width: fc.integer({ max: 3840, min: 760 }),
  });

  test("snaps to whole cells and covers the kicker's footprint", () => {
    fc.assert(
      fc.property(
        viewport,
        fc.double({ max: 1, min: 0, noNaN: true }),
        (subject, at) => {
          const center = { x: subject.width * at, y: subject.height * at };
          const grid = kickerGrid(center, subject);

          expect(grid).toBeDefined();

          if (grid === undefined) {
            return;
          }

          const reach =
            Math.hypot(KICKER.ramp + KICKER.table, KICKER.width) / 2;

          expect(Math.abs(grid.left % CELL.width)).toBe(0);
          expect(Math.abs(grid.top % CELL.height)).toBe(0);
          expect(grid.left).toBeLessThanOrEqual(center.x - reach);
          expect(grid.top).toBeLessThanOrEqual(center.y - reach);
          expect(grid.left + grid.cols * CELL.width).toBeGreaterThanOrEqual(
            center.x + reach
          );
          expect(grid.top + grid.rows * CELL.height).toBeGreaterThanOrEqual(
            center.y + reach
          );
        }
      )
    );
  });

  test("is undefined once the kicker is off screen", () => {
    expect(
      kickerGrid({ x: 500, y: -1000 }, { height: 900, width: 1440 })
    ).toBeUndefined();
    expect(
      kickerGrid({ x: 500, y: 2000 }, { height: 900, width: 1440 })
    ).toBeUndefined();
  });
});
