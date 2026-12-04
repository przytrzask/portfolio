import { type GrabKind, NO_TRICK, type Trick } from "./features.ts";
import { TURN } from "./path.ts";
import {
  type Arm,
  HERO_BOX,
  HERO_CAMERA,
  HERO_POSE,
  type Pose,
  RIG,
} from "./skier-view.ts";

export type { Pose } from "./skier-view.ts";

export const DROP_SCREENS = 0.45;

export const RIDER_SIZE = 130;

export const RUN_POSE = {
  crouch: 0.85,
  lean: 0.35,
  spread: 0.3,
  swing: -0.4,
  trail: 1.15,
} as const;

export const CARVE_CROUCH = { depth: 0.25 } as const;

export const CARVE_ARMS = { drive: 0.25, drop: 0.2 } as const;

export const POLE_PLANT = { reach: 0.45, tip: 0.15, tuck: 0.1 } as const;

export const ROLL = { max: 0.4, perTurn: 0.35 / TURN.full } as const;

export const TWIST = { max: 0.55, perHeading: 0.45 } as const;

const TORSO_PER_CROUCH =
  RIG.perCrouch.shin + RIG.perCrouch.thigh + RIG.perCrouch.hip;

export type Viewport = Readonly<{ width: number; height: number }>;

export type Box = Readonly<{ x: number; y: number; size: number }>;

export type Point = Readonly<{ x: number; y: number }>;

export type Start = Point &
  Readonly<{ heading: number; turn: number; plant: number }>;

export type DropIn = Readonly<{
  t: number;
  box: Box;
  pose: Pose;
  camera: number;
  yaw: number;
  twist: number;
  roll: number;
  flip: number;
  tilt: number;
}>;

const clamp01 = (value: number): number => Math.min(1, Math.max(0, value));

const lerp = (from: number, to: number, t: number): number =>
  from * (1 - t) + to * t;

const ease = (t: number): number => t * t * (3 - 2 * t);

export const dropDistance = (viewport: Viewport): number =>
  viewport.height * DROP_SCREENS;

export const dropProgress = (scrollY: number, viewport: Viewport): number => {
  const drop = dropDistance(viewport);

  return drop <= 0 ? 1 : ease(clamp01(scrollY / drop));
};

export const HANDOFF_SLACK = 0.25;

export const handoffScroll = (viewport: Viewport): number =>
  Math.floor(dropDistance(viewport)) - HANDOFF_SLACK;

export const inDropIn = (scrollY: number, viewport: Viewport): boolean =>
  scrollY < handoffScroll(viewport);

export const heroBox = (viewport: Viewport): Box => ({
  size: Math.min(
    viewport.width * HERO_BOX.width,
    viewport.height * HERO_BOX.height
  ),
  x: viewport.width * HERO_BOX.x,
  y: viewport.height * HERO_BOX.y,
});

const clampTo = (limit: number, value: number): number =>
  Math.min(limit, Math.max(-limit, value));

export const poleFor = (
  tilt: number,
  crouch: number,
  lean: number,
  swing: number
): number => tilt - (TORSO_PER_CROUCH * crouch + lean) - swing;

export const carveLoad = (turn: number): number =>
  Math.min(1, Math.abs(turn) / TURN.full);

const carveArm = (
  rider: Start,
  crouch: number,
  lean: number,
  side: 0 | 1
): Arm => {
  const load = carveLoad(rider.turn);
  const inside = (rider.turn > 0 ? 1 : 0) === side;

  const swing =
    RUN_POSE.swing +
    (inside ? -CARVE_ARMS.drive * load : CARVE_ARMS.drop * load);

  const trail = poleFor(RUN_POSE.trail, crouch, lean, swing);
  const pole = inside ? trail : trail - CARVE_ARMS.drop * load;
  const reach = (rider.plant > 0 ? 1 : 0) === side ? Math.abs(rider.plant) : 0;
  const planted = swing - POLE_PLANT.reach * reach;
  const down = poleFor(POLE_PLANT.tip, crouch, lean, planted);

  return {
    pole: lerp(pole, down, reach),
    spread: RUN_POSE.spread - POLE_PLANT.tuck * reach,
    swing: planted,
  };
};

export const runPose = (rider: Start): Pose => {
  const crouch =
    RUN_POSE.crouch - CARVE_CROUCH.depth * (1 - carveLoad(rider.turn));

  const { lean } = RUN_POSE;

  return {
    arms: [carveArm(rider, crouch, lean, 0), carveArm(rider, crouch, lean, 1)],
    crouch,
    fold: 0,
    lean,
    legs: HERO_POSE.legs,
    skis: HERO_POSE.skis,
  };
};

export const rollAt = (turn: number): number =>
  clampTo(ROLL.max, -turn * ROLL.perTurn);

export const twistAt = (heading: number): number =>
  clampTo(TWIST.max, -heading * TWIST.perHeading);

const lerpArm = (from: Arm, to: Arm, t: number): Arm => ({
  pole: lerp(from.pole, to.pole, t),
  spread: lerp(from.spread, to.spread, t),
  swing: lerp(from.swing, to.swing, t),
});

const lerpPose = (from: Pose, to: Pose, t: number): Pose => ({
  arms: [
    lerpArm(from.arms[0], to.arms[0], t),
    lerpArm(from.arms[1], to.arms[1], t),
  ],
  crouch: lerp(from.crouch, to.crouch, t),
  fold: lerp(from.fold, to.fold, t),
  lean: lerp(from.lean, to.lean, t),
  legs: {
    shin: lerp(from.legs.shin, to.legs.shin, t),
    thigh: lerp(from.legs.thigh, to.legs.thigh, t),
    torso: lerp(from.legs.torso, to.legs.torso, t),
  },
  skis: {
    lift: lerp(from.skis.lift, to.skis.lift, t),
    pitch: lerp(from.skis.pitch, to.skis.pitch, t),
    roll: lerp(from.skis.roll, to.skis.roll, t),
    yaw: lerp(from.skis.yaw, to.skis.yaw, t),
  },
});

export type GrabPose = Readonly<{ pose: Pose; twist: number; tilt: number }>;

export const GRABS: Readonly<Record<GrabKind, GrabPose>> = {
  mute: {
    pose: {
      arms: [
        { pole: 1.4, spread: 0.02, swing: -0.58 },
        { pole: 0.7, spread: 1.35, swing: 0.5 },
      ],
      crouch: 1.2,
      fold: 1,
      lean: 0,
      legs: { shin: 1.1, thigh: -2.7, torso: 0.67 },
      skis: { lift: 0.18, pitch: 0.25, roll: -0.4, yaw: -0.8 },
    },
    tilt: 0.4,
    twist: 0.6,
  },
  safety: {
    pose: {
      arms: [
        { pole: 1, spread: 1.2, swing: -0.6 },
        { pole: 1.2, spread: -0.23, swing: -0.2 },
      ],
      crouch: 1.2,
      fold: 1,
      lean: 0,
      legs: { shin: 0.9, thigh: -2.7, torso: 0.28 },
      skis: { lift: 0.24, pitch: 0.1, roll: -0.3, yaw: 0 },
    },
    tilt: 0.3,
    twist: -0.15,
  },
};

const TUCK_ARM: Arm = {
  pole: poleFor(0.8, 1.2, 0.3, -1),
  spread: -0.1,
  swing: -1,
};

export const TUCK_POSE: Pose = {
  arms: [TUCK_ARM, TUCK_ARM],
  crouch: 1.2,
  fold: 0,
  lean: 0.3,
  legs: HERO_POSE.legs,
  skis: HERO_POSE.skis,
};

export const runFrame = (rider: Start, trick: Trick = NO_TRICK): DropIn => {
  const ground = 1 - trick.airborne;
  const run = runPose(rider);
  const loaded = { ...run, crouch: run.crouch + trick.crouch };
  const grab = GRABS[trick.kind];
  const tucked = lerpPose(loaded, TUCK_POSE, trick.tuck);

  return {
    box: { size: RIDER_SIZE * (1 + trick.lift), x: rider.x, y: rider.y },
    camera: 1,
    flip: trick.flip,
    pose: lerpPose(tucked, grab.pose, trick.grab),
    roll: rollAt(rider.turn) * ground,
    t: 1,
    tilt: grab.tilt * trick.grab,
    twist: lerp(twistAt(rider.heading) * ground, grab.twist, trick.grab),
    yaw: rider.heading + trick.spin,
  };
};

export const DROP_FLIP = { from: 0.12, to: 0.88 } as const;

const FULL_TURN = Math.PI * 2;

const window01 = (t: number): number =>
  clamp01((t - DROP_FLIP.from) / (DROP_FLIP.to - DROP_FLIP.from));

export const dropFlip = (t: number): number => {
  const u = window01(t);

  return u <= 0 || u >= 1
    ? 0
    : -FULL_TURN * u * u * u * (u * (u * 6 - 15) + 10);
};

export const dropTuck = (t: number): number => {
  const u = window01(t);

  return u <= 0 || u >= 1 ? 0 : Math.sin(Math.PI * u) ** 2;
};

export const dropIn = (
  scrollY: number,
  viewport: Viewport,
  from: Box,
  to: Start
): DropIn => {
  const t = dropProgress(scrollY, viewport);
  const start = Math.max(from.size, RIDER_SIZE);
  const end = runFrame(to);

  return {
    box: {
      size: lerp(start, RIDER_SIZE, t),
      x: lerp(from.x, to.x, t),
      y: lerp(from.y, to.y, t),
    },
    camera: t,
    flip: dropFlip(t),
    pose: lerpPose(lerpPose(HERO_POSE, end.pose, t), TUCK_POSE, dropTuck(t)),
    roll: end.roll * t,
    t,
    tilt: 0,
    twist: end.twist * t,
    yaw: lerp(HERO_CAMERA.yaw, to.heading, t),
  };
};

export const GAZE = {
  follow: 0.12,
  lean: 0.12,
  rest: 0.001,
  twist: 0.3,
  yaw: 0.35,
} as const;

export type Gaze = Readonly<{ x: number; y: number }>;

export const NO_GAZE: Gaze = { x: 0, y: 0 };

const clampUnit = (value: number): number => Math.min(1, Math.max(-1, value));

export const gazeAt = (pointer: Point, box: Box, viewport: Viewport): Gaze => ({
  x: clampUnit((pointer.x - box.x) / Math.max(1, viewport.width / 2)),
  y: clampUnit((pointer.y - box.y) / Math.max(1, viewport.height / 2)),
});

export const easeGaze = (current: Gaze, target: Gaze): Gaze => ({
  x: lerp(current.x, target.x, GAZE.follow),
  y: lerp(current.y, target.y, GAZE.follow),
});

export const gazeSettled = (current: Gaze, target: Gaze): boolean =>
  Math.abs(current.x - target.x) < GAZE.rest &&
  Math.abs(current.y - target.y) < GAZE.rest;

export const withGaze = (frame: DropIn, gaze: Gaze): DropIn => {
  const weight = 1 - frame.t;

  return weight === 0
    ? frame
    : {
        ...frame,
        pose: {
          ...frame.pose,
          lean: frame.pose.lean - gaze.y * GAZE.lean * weight,
        },
        twist: frame.twist - gaze.x * GAZE.twist * weight,
        yaw: frame.yaw - gaze.x * GAZE.yaw * weight,
      };
};
