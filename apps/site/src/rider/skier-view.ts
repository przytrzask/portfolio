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

export type Arm = Readonly<{ swing: number; spread: number; pole: number }>;

export type Legs = Readonly<{ shin: number; thigh: number; torso: number }>;

export type Skis = Readonly<{
  lift: number;
  pitch: number;
  yaw: number;
  roll: number;
}>;

export type Pose = Readonly<{
  crouch: number;
  lean: number;
  arms: readonly [Arm, Arm];
  fold: number;
  legs: Legs;
  skis: Skis;
}>;

export const STRAIGHT_LEGS: Legs = { shin: 0, thigh: 0, torso: 0 };

export const FLAT_SKIS: Skis = { lift: 0, pitch: 0, roll: 0, yaw: 0 };

const HERO_ARM: Arm = { pole: RIG.pole.rotation[0], spread: 0, swing: -0.45 };

export const HERO_POSE: Pose = {
  arms: [HERO_ARM, HERO_ARM],
  crouch: 0.12,
  fold: 0,
  lean: 0.03,
  legs: STRAIGHT_LEGS,
  skis: FLAT_SKIS,
};

export const HERO_BOX = { height: 0.92, width: 0.46, x: 0.74, y: 0.5 } as const;

export const POSTER_VIEW = 1000;

export const POSTER_FILE = "skier.webp";

export const MODEL_FILE = "models/skier.glb";
