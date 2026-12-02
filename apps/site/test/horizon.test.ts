import * as fc from "fast-check";
import { describe, expect, test } from "vitest";

import {
  BACKDROP,
  backdropRows,
  horizonPose,
  placeBackdrop,
  placeRidges,
  RIDGES,
  ridgeProfile,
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
  test("puts every peak and tree beyond the horizon, the same way each time", () => {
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

describe("placeRidges", () => {
  test("stacks flat ridges beyond the horizon, the far one tallest and widest", () => {
    fc.assert(
      fc.property(
        fc.integer({ max: 3840, min: 760 }),
        fc.integer({ max: 1200, min: -400 }),
        viewport,
        (width, horizon, subject) => {
          const ridges = placeRidges(width, horizon, subject);

          expect(ridges).toHaveLength(RIDGES.length);

          ridges.forEach((ridge, index) => {
            const nearer = ridges[index + 1];

            expect(ridge.z).toBeLessThan(horizon);

            if (nearer !== undefined) {
              expect(ridge.z).toBeLessThan(nearer.z);
              expect(ridge.height).toBeGreaterThan(nearer.height);
              expect(ridge.width).toBeGreaterThan(nearer.width);
            }
          });
        }
      )
    );
  });

  test("draws each ridge as a skyline that starts and ends on the ground and never tops its height", () => {
    fc.assert(
      fc.property(viewport, (subject) => {
        for (const ridge of placeRidges(1440, 450, subject)) {
          const profile = ridgeProfile(ridge);

          expect(profile[0]?.[1]).toBe(0);
          expect(profile.at(-1)?.[1]).toBe(0);

          profile.forEach(([x, y], index) => {
            expect(y).toBeGreaterThanOrEqual(0);
            expect(y).toBeLessThanOrEqual(ridge.height);
            expect(x).toBeGreaterThan(profile[index - 1]?.[0] ?? -Infinity);
          });
        }
      })
    );
  });

  test("the flat hero has only ridges, the draft only mountains", () => {
    expect(backdropRows("flat")).toHaveLength(0);
    expect(backdropRows("draft").every((row) => row.kind === "mountain")).toBe(
      true
    );
    expect(backdropRows("full")).toEqual(BACKDROP);
  });
});
