import * as fc from "fast-check";
import { describe, expect, test } from "vitest";

import {
  BACKDROP,
  horizonPose,
  placeBackdrop,
  terrainPose,
  topPose,
} from "../src/rider/horizon.ts";

const viewport = fc.record({
  height: fc.integer({ max: 2160, min: 400 }),
  width: fc.integer({ max: 3840, min: 760 }),
});

const center = fc.record({
  x: fc.integer({ max: 2000, min: 0 }),
  z: fc.integer({ max: 9000, min: 0 }),
});

const tilt = fc.double({ max: 1, min: 0, noNaN: true });

describe("terrainPose", () => {
  test("starts at the horizon and ends exactly on the top-down camera", () => {
    fc.assert(
      fc.property(viewport, center, (subject, at) => {
        expect(terrainPose(subject, at, 0)).toEqual(horizonPose(subject, at));
        expect(terrainPose(subject, at, 1)).toEqual(topPose(subject, at));
      })
    );
  });

  test("moves smoothly with the drop-in", () => {
    fc.assert(
      fc.property(viewport, center, tilt, (subject, at, t) => {
        const near = Math.min(1, t + 0.001);
        const a = terrainPose(subject, at, t);
        const b = terrainPose(subject, at, near);

        for (const key of ["position", "target", "up"] as const) {
          a[key].forEach((value, index) => {
            expect(Math.abs(value - (b[key][index] ?? 0))).toBeLessThan(
              subject.height
            );
          });
        }
      })
    );
  });

  test("looks up the slope, slightly above level, at the start", () => {
    fc.assert(
      fc.property(viewport, center, (subject, at) => {
        const pose = horizonPose(subject, at);

        expect(pose.target[2]).toBeLessThan(pose.position[2]);
        expect(pose.target[1]).toBeGreaterThan(pose.position[1]);
      })
    );
  });
});

describe("placeBackdrop", () => {
  test("widening the viewport around a fixed course shifts the ranges without reshaping them", () => {
    fc.assert(
      fc.property(
        viewport,
        fc.integer({ min: 1, max: 1000 }),
        ({ width }, extra) => {
          const original = placeBackdrop(width, 0);
          const wider = placeBackdrop(width, 0, width + extra);

          wider.forEach(({ x, ...peak }, index) => {
            const before = original[index];

            expect(before).toMatchObject(peak);
            expect(x).toBeCloseTo((before?.x ?? 0) - extra * 0.115);
          });
        }
      )
    );
  });

  test("puts every peak beyond the horizon, the same way each time", () => {
    fc.assert(
      fc.property(
        fc.integer({ max: 3840, min: 760 }),
        fc.integer({ max: 1200, min: -400 }),
        (width, horizon) => {
          const backdrop = placeBackdrop(width, horizon);

          expect(backdrop).toHaveLength(
            BACKDROP.reduce((total, row) => total + row.count, 0)
          );
          expect(placeBackdrop(width, horizon)).toEqual(backdrop);

          for (const item of backdrop) {
            expect(item.y).toBeLessThan(horizon);
            expect(item.height).toBeGreaterThan(0);
          }
        }
      )
    );
  });
});
