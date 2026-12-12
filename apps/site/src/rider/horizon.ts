import type { Viewport } from "./drop-in.ts";
import { random, type Scenery, TERRAIN_CAMERA } from "./features.ts";

export type Vec3 = readonly [number, number, number];

export type Pose = Readonly<{ position: Vec3; target: Vec3; up: Vec3 }>;

export const HORIZON = {
  eye: 140,
  look: 1000,
  rise: 0.3,
} as const;

export type BackdropRow = Readonly<{
  count: number;
  depth: Readonly<{ min: number; max: number }>;
  size: Readonly<{ min: number; max: number }>;
  kind: Scenery["kind"];
  height: number;
  spread: number;
  glyph: number;
}>;

const RANGE_SCALE = { width: 1.47, height: 1.34, spread: 1.23 } as const;

export const BACKDROP: ReadonlyArray<BackdropRow> = [
  {
    count: 7,
    depth: { max: 5200, min: 3600 },
    glyph: 5,
    height: 0.85,
    kind: "mountain",
    size: { max: 2400, min: 1400 },
    spread: 2.6,
  },
  {
    count: 6,
    depth: { max: 2800, min: 1900 },
    glyph: 3,
    height: 0.7,
    kind: "mountain",
    size: { max: 900, min: 500 },
    spread: 1.9,
  },
];

const lerp = (from: number, to: number, t: number): number =>
  from + (to - from) * t;

const lerp3 = (from: Vec3, to: Vec3, t: number): Vec3 => [
  lerp(from[0], to[0], t),
  lerp(from[1], to[1], t),
  lerp(from[2], to[2], t),
];

export const topPose = (
  viewport: Viewport,
  center: Readonly<{ x: number; z: number }>
): Pose => ({
  position: [center.x, viewport.height * TERRAIN_CAMERA.height, center.z],
  target: [center.x, 0, center.z],
  up: [0, 0, -1],
});

export const horizonPose = (
  viewport: Viewport,
  center: Readonly<{ x: number; z: number }>
): Pose => {
  const half = viewport.height / 2 / (viewport.height * TERRAIN_CAMERA.height);

  return {
    position: [center.x, HORIZON.eye, center.z],
    target: [
      center.x,
      HORIZON.eye + HORIZON.rise * half * HORIZON.look,
      center.z - HORIZON.look,
    ],
    up: [0, 1, 0],
  };
};

export const terrainPose = (
  viewport: Viewport,
  center: Readonly<{ x: number; z: number }>,
  tilt: number
): Pose => {
  if (tilt >= 1) {
    return topPose(viewport, center);
  }

  const from = horizonPose(viewport, center);
  const to = topPose(viewport, center);

  return {
    position: lerp3(from.position, to.position, tilt),
    target: lerp3(from.target, to.target, tilt),
    up: lerp3(from.up, to.up, tilt),
  };
};

export type Backdrop = Scenery & Readonly<{ glyph: number }>;

export const placeBackdrop = (
  width: number,
  horizonZ: number,
  viewportWidth = width
): ReadonlyArray<Backdrop> =>
  BACKDROP.flatMap((row, rowIndex) =>
    Array.from({ length: row.count }, (_, index): Backdrop => {
      const seed = Math.imul(rowIndex + 1, 2_654_435_761) ^ (index * 40_503);
      const roll = (salt: number): number => random(seed ^ salt);
      const along = (index + 0.2 + roll(1) * 0.6) / row.count;
      const size = lerp(row.size.min, row.size.max, roll(2));
      const x = width / 2 + (along - 0.5) * width * row.spread;

      return {
        glyph: row.glyph,
        heading: roll(3) * Math.PI * 2,
        height: size * row.height * (0.8 + roll(4) * 0.4) * RANGE_SCALE.height,
        kind: row.kind,
        seed,
        size: size * RANGE_SCALE.width,
        x: viewportWidth / 2 + (x - viewportWidth / 2) * RANGE_SCALE.spread,
        y: horizonZ - lerp(row.depth.min, row.depth.max, roll(5)),
      };
    })
  );
