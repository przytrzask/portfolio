import { NO_TRICK, type Trick } from "./features.ts";
import { HERO_BOX, HERO_CAMERA, HERO_POSE } from "./skier-view.ts";

export const DROP_SCREENS = 0.45;

export const RIDER_SIZE = 130;

export const RUN_POSE = { arms: 0.9, crouch: 0.85, lean: 0.35 } as const;

export const CARVE_CROUCH = { depth: 0.25, turn: 0.5 } as const;

export const ROLL = { max: 0.35, perHeading: 0.5 } as const;

export type Viewport = Readonly<{ width: number; height: number }>;

export type Box = Readonly<{ x: number; y: number; size: number }>;

export type Point = Readonly<{ x: number; y: number }>;

export type Start = Point & Readonly<{ heading: number }>;

export type Pose = Readonly<{ crouch: number; lean: number; arms: number }>;

export type DropIn = Readonly<{
  t: number;
  box: Box;
  pose: Pose;
  camera: number;
  yaw: number;
  twist: number;
  roll: number;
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

export const runPose = (heading: number): Pose => ({
  arms: RUN_POSE.arms,
  crouch:
    RUN_POSE.crouch -
    CARVE_CROUCH.depth *
      (1 - Math.min(1, Math.abs(heading) / CARVE_CROUCH.turn)),
  lean: RUN_POSE.lean,
});

export const rollAt = (heading: number): number =>
  Math.min(ROLL.max, Math.max(-ROLL.max, -heading * ROLL.perHeading));

export const runFrame = (rider: Start, trick: Trick = NO_TRICK): DropIn => {
  const pose = runPose(rider.heading);

  return {
    box: { size: RIDER_SIZE * (1 + trick.lift), x: rider.x, y: rider.y },
    camera: 1,
    pose: {
      arms: pose.arms + trick.arms,
      crouch: pose.crouch + trick.crouch,
      lean: pose.lean,
    },
    roll: rollAt(rider.heading) * (1 - trick.airborne),
    t: 1,
    twist: 0,
    yaw: rider.heading + trick.spin,
  };
};

export const dropIn = (
  scrollY: number,
  viewport: Viewport,
  from: Box,
  to: Start
): DropIn => {
  const t = dropProgress(scrollY, viewport);
  const start = Math.max(from.size, RIDER_SIZE);
  const end = runPose(to.heading);

  return {
    box: {
      size: lerp(start, RIDER_SIZE, t),
      x: lerp(from.x, to.x, t),
      y: lerp(from.y, to.y, t),
    },
    camera: t,
    pose: {
      arms: lerp(HERO_POSE.arms, end.arms, t),
      crouch: lerp(HERO_POSE.crouch, end.crouch, t),
      lean: lerp(HERO_POSE.lean, end.lean, t),
    },
    roll: rollAt(to.heading) * t,
    t,
    twist: 0,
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
