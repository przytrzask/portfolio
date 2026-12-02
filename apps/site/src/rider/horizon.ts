import type { Viewport } from "./drop-in.ts";
import { random, type Scenery, TERRAIN_CAMERA } from "./features.ts";

export type Vec3 = readonly [number, number, number];

export type Pose = Readonly<{ position: Vec3; target: Vec3; up: Vec3 }>;

export const HORIZON = {
  eye: 140,
  look: 1000,
  rise: 0.3,
} as const;

export type BackdropTone = "full" | "draft" | "flat";

export type BackdropRow = Readonly<{
  count: number;
  depth: Readonly<{ min: number; max: number }>;
  size: Readonly<{ min: number; max: number }>;
  kind: Scenery["kind"];
  height: number;
  spread: number;
  glyph: number;
}>;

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
  {
    count: 14,
    depth: { max: 900, min: 520 },
    glyph: 1.3,
    height: 1.3,
    kind: "tree",
    size: { max: 70, min: 40 },
    spread: 1.3,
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

export type Backdrop = Scenery &
  Readonly<{ glyph: number; tone: BackdropTone }>;

const ROWS = {
  draft: BACKDROP.filter((row) => row.kind === "mountain"),
  flat: [],
  full: BACKDROP,
} as const satisfies Record<BackdropTone, ReadonlyArray<BackdropRow>>;

export const backdropRows = (tone: BackdropTone): ReadonlyArray<BackdropRow> =>
  ROWS[tone];

export const placeBackdrop = (
  width: number,
  horizonZ: number,
  tone: BackdropTone = "full"
): ReadonlyArray<Backdrop> =>
  backdropRows(tone).flatMap((row, rowIndex) =>
    Array.from({ length: row.count }, (_, index): Backdrop => {
      const seed = Math.imul(rowIndex + 1, 2_654_435_761) ^ (index * 40_503);
      const roll = (salt: number): number => random(seed ^ salt);
      const along = (index + 0.2 + roll(1) * 0.6) / row.count;
      const size = lerp(row.size.min, row.size.max, roll(2));

      return {
        glyph: row.glyph,
        heading: roll(3) * Math.PI * 2,
        height: size * row.height * (0.8 + roll(4) * 0.4),
        kind: row.kind,
        seed,
        size,
        tone,
        x: width / 2 + (along - 0.5) * width * row.spread,
        y: horizonZ - lerp(row.depth.min, row.depth.max, roll(5)),
      };
    })
  );

export type Ridge = Readonly<{
  z: number;
  x: number;
  width: number;
  height: number;
  glyph: number;
  light: number;
  faint: boolean;
  seed: number;
}>;

export const RIDGES = [
  { depth: 4200, faint: true, glyph: 6, light: 0.85, rise: 0.42 },
  { depth: 2600, faint: false, glyph: 3.6, light: 0.62, rise: 0.3 },
  { depth: 1500, faint: false, glyph: 2.1, light: 0.4, rise: 0.17 },
] as const;

const RIDGE_POINTS = 28;

const FOV_HALF = 0.5 / TERRAIN_CAMERA.height;

export const placeRidges = (
  width: number,
  horizonZ: number,
  viewport: Viewport
): ReadonlyArray<Ridge> =>
  RIDGES.map((layer, index) => ({
    faint: layer.faint,
    glyph: layer.glyph,
    height: layer.rise * 2 * layer.depth * FOV_HALF,
    light: layer.light,
    seed: Math.imul(index + 7, 2_246_822_519),
    width:
      2.4 *
      layer.depth *
      FOV_HALF *
      Math.max(1, viewport.width / viewport.height),
    x: width / 2,
    z: horizonZ - layer.depth,
  }));

export const ridgeProfile = (
  ridge: Ridge
): ReadonlyArray<readonly [number, number]> => {
  const peaks = Array.from({ length: RIDGE_POINTS + 1 }, (_, index) => {
    const t = index / RIDGE_POINTS;
    const swell = Math.sin(Math.PI * t) ** 0.6;
    const crag = 0.35 + 0.65 * random(ridge.seed ^ (index * 977));
    const peak = index % 2 === 0 ? crag : crag * 0.55;

    return [
      (t - 0.5) * ridge.width,
      index === 0 || index === RIDGE_POINTS ? 0 : ridge.height * swell * peak,
    ] as const;
  });

  return peaks;
};
