import * as fc from "fast-check";
import { describe, expect, test } from "vitest";

import {
  CARVE_AMPLITUDE,
  CARVE_PERIOD,
  type Course,
  crossings,
  headingAt,
  keyframes,
  LANE,
  MAX_TANGENT,
  pathD,
  PLANT,
  plantAt,
  RIDER_SCREEN_Y,
  riderAt,
  riderRange,
  riderY,
  runStart,
  samplePath,
  type Side,
  turnAt,
  xAt,
  type Zone,
} from "../src/rider/path.ts";

const MIN_GAP = 40;

const zoneSpec = fc.record({
  gap: fc.integer({ max: 600, min: MIN_GAP }),
  height: fc.integer({ max: 1400, min: 120 }),
  side: fc.constantFrom<Side>("left", "right"),
});

const course = fc
  .record({
    first: fc.integer({ max: 200, min: 0 }),
    specs: fc.array(zoneSpec, { maxLength: 8, minLength: 1 }),
    width: fc.integer({ max: 2560, min: 760 }),
  })
  .map(({ first, specs, width }): Course => {
    const zones = specs.reduce<Array<Zone>>((built, spec) => {
      const top = (built.at(-1)?.bottom ?? first - spec.gap) + spec.gap;

      built.push({ bottom: top + spec.height, side: spec.side, top });

      return built;
    }, []);

    return { width, zones };
  });

const span = (subject: Course) => ({
  from: (subject.zones[0]?.top ?? 0) - 400,
  to: (subject.zones.at(-1)?.bottom ?? 0) + 400,
});

const maxSlope = (subject: Course): number => {
  const amplitude = subject.width * CARVE_AMPLITUDE;
  const carve = amplitude / CARVE_PERIOD;

  const crossing =
    (1.5 * (subject.width * (LANE.left - LANE.right) + amplitude)) / MIN_GAP +
    2 * carve;

  return Math.max(carve, crossing);
};

const roomy = fc
  .record({
    gaps: fc.array(fc.integer({ max: 120, min: MIN_GAP }), {
      maxLength: 5,
      minLength: 1,
    }),
    height: fc.integer({ max: 1200, min: 480 }),
    width: fc.integer({ max: 2560, min: 760 }),
  })
  .map(({ gaps, height, width }): Course => {
    const zones = gaps.reduce<Array<Zone>>(
      (built, gap, index) => {
        const top = (built.at(-1)?.bottom ?? 0) + gap;

        built.push({
          bottom: top + height,
          side: index % 2 === 0 ? "right" : "left",
          top,
        });

        return built;
      },
      [{ bottom: height, side: "left", top: 0 }]
    );

    return { width, zones };
  });

const radius = (subject: Course, y: number): number => {
  const h = 0.5;
  const before = xAt(subject, y - h);
  const at = xAt(subject, y);
  const after = xAt(subject, y + h);
  const slope = (after - before) / (2 * h);
  const bend = Math.abs(after - 2 * at + before) / (h * h);

  return (1 + slope * slope) ** 1.5 / Math.max(bend, 1e-12);
};

describe("xAt", () => {
  test("stays inside the page width", () => {
    fc.assert(
      fc.property(
        course,
        fc.double({ max: 1, min: 0, noNaN: true }),
        (subject, t) => {
          const { from, to } = span(subject);
          const x = xAt(subject, from + (to - from) * t);

          expect(x).toBeGreaterThanOrEqual(0);
          expect(x).toBeLessThanOrEqual(subject.width);
        }
      )
    );
  });

  test("never jumps more than the steepest crossing allows per pixel", () => {
    fc.assert(
      fc.property(course, (subject) => {
        const { from, to } = span(subject);
        const limit = maxSlope(subject) + 1e-6;

        Array.from(
          { length: Math.ceil(to - from) },
          (_, step) => from + step
        ).forEach((y) => {
          expect(
            Math.abs(xAt(subject, y + 1) - xAt(subject, y))
          ).toBeLessThanOrEqual(limit);
        });
      }),
      { numRuns: 60 }
    );
  });

  test("is continuous across every zone boundary", () => {
    const epsilon = 1e-6;

    fc.assert(
      fc.property(course, (subject) => {
        subject.zones
          .flatMap((zone) => [zone.top, zone.bottom])
          .forEach((boundary) => {
            expect(
              Math.abs(
                xAt(subject, boundary + epsilon) -
                  xAt(subject, boundary - epsilon)
              )
            ).toBeLessThan(1e-2);
          });
      })
    );
  });

  test("turns into and out of each crossing without a kink", () => {
    const h = 1e-3;

    const slope = (subject: Course, y: number, side: number): number =>
      (xAt(subject, y + side * h) - xAt(subject, y)) / (side * h);

    fc.assert(
      fc.property(course, (subject) => {
        crossings(subject).forEach((crossing) => {
          if (
            crossing.end - crossing.start >
            MAX_TANGENT * CARVE_PERIOD * 0.9
          ) {
            return;
          }

          [
            crossing.start,
            crossing.from.bottom,
            crossing.to.top,
            crossing.end,
          ].forEach((boundary) => {
            expect(
              Math.abs(
                slope(subject, boundary, 1) - slope(subject, boundary, -1)
              )
            ).toBeLessThan(0.02);
          });
        });
      })
    );
  });

  test("turns no tighter than a 4 px radius when the zones beside a crossing have room", () => {
    fc.assert(
      fc.property(roomy, (subject) => {
        crossings(subject).forEach((crossing) => {
          for (let y = crossing.start - 40; y <= crossing.end + 40; y += 0.5) {
            expect(radius(subject, y)).toBeGreaterThan(4);
          }
        });
      }),
      { numRuns: 60 }
    );
  });

  test("rides beside each panel, on the side away from it", () => {
    const subject: Course = {
      width: 1000,
      zones: [
        { bottom: 900, side: "left", top: 0 },
        { bottom: 2100, side: "right", top: 1200 },
      ],
    };

    expect(xAt(subject, 0)).toBeCloseTo(800);
    expect(xAt(subject, 1200)).toBeCloseTo(200);
  });
});

describe("headingAt", () => {
  test("points along the sampled path, 0 straight down, positive to the right", () => {
    fc.assert(
      fc.property(
        course,
        fc.double({ max: 1, min: 0, noNaN: true }),
        (subject, t) => {
          const { from, to } = span(subject);
          const y = from + (to - from) * t;
          const heading = headingAt(subject, y);
          const dx = xAt(subject, y + 4) - xAt(subject, y - 4);

          expect(Math.abs(heading)).toBeLessThan(Math.PI / 2);
          expect(Math.tan(heading)).toBeCloseTo(dx / 8, 6);
        }
      )
    );
  });
});

describe("riderAt", () => {
  const scene = fc.record({
    pageTop: fc.integer({ max: 400, min: 0 }),
    scrollY: fc.double({ max: 8000, min: 0, noNaN: true }),
    viewport: fc.integer({ max: 1200, min: 500 }),
  });

  test("sits on xAt at the rider's y, which holds 36% down the viewport", () => {
    fc.assert(
      fc.property(course, scene, (subject, { pageTop, scrollY, viewport }) => {
        const rider = riderAt(subject, scrollY, viewport, pageTop);

        expect(rider.y).toBe(riderY(scrollY, viewport, pageTop));
        expect(rider.y + pageTop - scrollY).toBeCloseTo(
          viewport * RIDER_SCREEN_Y,
          6
        );
        expect(rider.x).toBe(xAt(subject, rider.y));
        expect(rider.heading).toBe(headingAt(subject, rider.y));
      })
    );
  });

  test("starts the run where the range starts and ends it where the range ends", () => {
    fc.assert(
      fc.property(
        course,
        scene,
        fc.double({ max: 0.6, min: 0, noNaN: true }),
        (subject, { pageTop, viewport }, screens) => {
          const drop = viewport * screens;

          const documentHeight =
            (subject.zones.at(-1)?.bottom ?? 0) + viewport + drop + pageTop;

          const range = riderRange(documentHeight, viewport, pageTop, drop);

          expect(riderAt(subject, drop, viewport, pageTop).y).toBeCloseTo(
            range.start,
            6
          );
          expect(
            riderAt(subject, documentHeight - viewport, viewport, pageTop).y
          ).toBeCloseTo(range.end, 6);
        }
      )
    );
  });

  test("stays inside the page width", () => {
    fc.assert(
      fc.property(course, scene, (subject, { pageTop, scrollY, viewport }) => {
        const { x } = riderAt(subject, scrollY, viewport, pageTop);

        expect(x).toBeGreaterThanOrEqual(0);
        expect(x).toBeLessThanOrEqual(subject.width);
      })
    );
  });

  test("turns its heading smoothly across every zone and crossing boundary, never flipping", () => {
    fc.assert(
      fc.property(course, (subject) => {
        const boundaries = [
          ...subject.zones.flatMap((zone) => [zone.top, zone.bottom]),
          ...crossings(subject).flatMap((crossing) => [
            crossing.start,
            crossing.end,
          ]),
        ];

        boundaries.forEach((boundary) => {
          const before = headingAt(subject, boundary - 0.01);
          const after = headingAt(subject, boundary + 0.01);

          expect(Math.abs(before)).toBeLessThan(Math.PI / 2);
          expect(Math.abs(after)).toBeLessThan(Math.PI / 2);
          expect(Math.abs(after - before)).toBeLessThan(0.02);
        });
      })
    );
  });
});

describe("pathD", () => {
  test("starts at the rider's start point", () => {
    fc.assert(
      fc.property(
        course,
        fc.integer({ max: 1200, min: 500 }),
        fc.integer({ max: 400, min: 0 }),
        fc.double({ max: 0.6, min: 0, noNaN: true }),
        (subject, viewport, pageTop, screens) => {
          const drop = viewport * screens;

          const documentHeight =
            (subject.zones.at(-1)?.bottom ?? 0) + viewport + drop;

          const range = riderRange(documentHeight, viewport, pageTop, drop);
          const d = pathD(samplePath(subject, range));

          expect(range.start).toBeCloseTo(
            viewport * RIDER_SCREEN_Y - pageTop + drop
          );
          expect(range.start + pageTop - drop).toBeCloseTo(
            viewport * RIDER_SCREEN_Y
          );
          expect(
            d.startsWith(
              `M${xAt(subject, range.start).toFixed(1)} ${range.start.toFixed(1)} `
            )
          ).toBe(true);
        }
      )
    );
  });
});

describe("keyframes", () => {
  test("run from 0 to 1 in order, so the rider keeps its screen height", () => {
    fc.assert(
      fc.property(
        course,
        fc.integer({ max: 1200, min: 500 }),
        (subject, viewport) => {
          const range = riderRange(
            (subject.zones.at(-1)?.bottom ?? 0) + viewport,
            viewport,
            0
          );

          const frames = keyframes(
            samplePath(subject, range),
            samplePath(subject, range, 7)
          );

          [frames.distances, frames.times].forEach((values) => {
            expect(values[0]).toBe(0);
            expect(values.at(-1)).toBe(1);
            values.slice(1).forEach((value, index) => {
              expect(value).toBeGreaterThanOrEqual(values[index] ?? 0);
            });
          });
        }
      )
    );
  });

  test("hold the rider still until the drop-in ends, then keep its screen height", () => {
    fc.assert(
      fc.property(
        course,
        fc.integer({ max: 1200, min: 500 }),
        fc.double({ max: 0.6, min: 0.05, noNaN: true }),
        (subject, viewport, screens) => {
          const drop = viewport * screens;

          const documentHeight =
            (subject.zones.at(-1)?.bottom ?? 0) + viewport + drop;

          const range = riderRange(documentHeight, viewport, 0, drop);
          const center = samplePath(subject, range);
          const frames = keyframes(center, center, drop);
          const scrollMax = documentHeight - viewport;
          const handoff = runStart(drop, center);

          expect(handoff).toBeCloseTo(drop / scrollMax);
          expect(frames.times[0]).toBe(0);
          expect(frames.distances[0]).toBe(0);
          expect(frames.times[1]).toBeCloseTo(handoff);
          expect(frames.distances[1]).toBe(0);
          expect(frames.times.at(-1)).toBe(1);
          expect(frames.distances.at(-1)).toBe(1);
          frames.times.slice(1).forEach((time, index) => {
            expect(time).toBeGreaterThanOrEqual(frames.times[index] ?? 0);
          });
        }
      )
    );
  });

  test("map scroll progress to the rider's y, not to its distance along the path", () => {
    const subject: Course = {
      width: 1280,
      zones: [
        { bottom: 800, side: "left", top: 0 },
        { bottom: 1800, side: "right", top: 1000 },
      ],
    };

    const frames = keyframes(samplePath(subject, riderRange(2600, 900, 0)));

    const drift = Math.max(
      ...frames.times.map((time, index) =>
        Math.abs(time - (frames.distances[index] ?? 0))
      )
    );

    expect(drift).toBeGreaterThan(0.01);
  });
});

describe("turnAt and plantAt", () => {
  const at = course.chain((subject) =>
    fc.record({
      course: fc.constant(subject),
      y: fc.double({
        max: span(subject).to,
        min: span(subject).from,
        noNaN: true,
      }),
    })
  );

  test("the rider is told about its own turn and pole plant", () => {
    fc.assert(
      fc.property(at, ({ course: subject, y }) => {
        const rider = riderAt(subject, y, 0, 0);

        expect(rider.turn).toBe(turnAt(subject, rider.y));
        expect(rider.plant).toBe(plantAt(subject, rider.y));
      })
    );
  });

  test("plants a pole only where the carve switches direction, on the new turn's inside", () => {
    fc.assert(
      fc.property(at, ({ course: subject, y }) => {
        const plant = plantAt(subject, y);
        const before = turnAt(subject, y - PLANT.span);
        const after = turnAt(subject, y + PLANT.span);

        expect(Math.abs(plant)).toBeLessThanOrEqual(1);

        if (plant !== 0) {
          expect(before * after).toBeLessThan(0);
          expect(Math.sign(plant)).toBe(Math.sign(after));
        }
      })
    );
  });

  test("plants at every switch of a long carve", () => {
    const subject: Course = {
      width: 1440,
      zones: [{ bottom: 4000, side: "left", top: 0 }],
    };

    const switches = [1, 2, 3].map((index) => CARVE_PERIOD * Math.PI * index);

    for (const y of switches) {
      expect(Math.abs(plantAt(subject, y))).toBeCloseTo(1, 6);
    }

    expect(plantAt(subject, CARVE_PERIOD * Math.PI * 1.5)).toBe(0);
  });
});
