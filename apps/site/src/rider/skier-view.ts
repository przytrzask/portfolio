export type Vec3 = readonly [number, number, number];

export const PARTS = [
  "SkiL",
  "Boots",
  "Shins",
  "Thighs",
  "Torso",
  "ArmL",
  "PoleL",
] as const;

export type Part = (typeof PARTS)[number];

export const RIG = {
  ankleY: 0.2,
  armX: 0.33,
  hipY: 0.8,
  kneeY: 0.47,
  perCrouch: { hip: 1.25, shin: 0.7, thigh: -1.6 },
  pivotY: 0.8,
  pole: { position: [0, -0.945, -0.339], rotation: [0.6, 0, 0] },
  shoulderY: 0.48,
  ski: { y: 0.04, z: 0.1 },
  skiX: 0.16,
} as const;

export const HERO_CAMERA = {
  far: 100,
  fov: 30,
  near: 0.1,
  position: [2.6, 1.5, 3.4],
  target: [0, 0.75, 0],
  up: [0, 1, 0],
  yaw: 0.35,
} as const;

export const TOP_CAMERA = {
  position: [0, 7.5, 0.01],
  up: [0, 0, -1],
} as const;

export const HERO_POSE = { arms: 0.3, crouch: 0.12, lean: 0.03 } as const;

export const HERO_BOX = { height: 0.92, width: 0.46, x: 0.74, y: 0.5 } as const;

export const XRAY = { color: "#0f1b2d", opacity: 0.6 } as const;

export const SNOW = "#e9eff7";

const channels = (hex: string): ReadonlyArray<number> =>
  [1, 3, 5].map((index) => Number.parseInt(hex.slice(index, index + 2), 16));

export const premix = (color: string, over: string, opacity: number): string =>
  `#${channels(color)
    .map((channel, index) =>
      Math.round(
        channel * opacity + (channels(over)[index] ?? 0) * (1 - opacity)
      )
        .toString(16)
        .padStart(2, "0")
    )
    .join("")}`;

export const XRAY_LINE = premix(XRAY.color, SNOW, XRAY.opacity);

export const XRAY_VIEW = 1000;

export const XRAY_FILE = "skier-xray.svg";

export const MODEL_FILE = "models/skier.glb";
