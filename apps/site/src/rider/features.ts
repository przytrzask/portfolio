import {
  type Course,
  crossings,
  headingAt,
  type Point,
  type Range,
  xAt,
} from "./path.ts";

export const KICKER = {
  approach: 50,
  height: 36,
  land: 80,
  lead: 240,
  maxAir: 240,
  minAir: 140,
  ramp: 84,
  table: 12,
  width: 92,
} as const;

export const TRICK = {
  arms: 1.1,
  grab: 0.4,
  land: 0.4,
  lift: 0.5,
  load: 0.25,
  pop: 0.45,
  rampLift: 0.08,
} as const;

export const TURN = Math.PI * 2;

export type Kicker = Readonly<{
  lip: number;
  x: number;
  heading: number;
  air: number;
}>;

export type Trick = Readonly<{
  lift: number;
  airborne: number;
  spin: number;
  crouch: number;
  arms: number;
}>;

export const NO_TRICK: Trick = {
  airborne: 0,
  arms: 0,
  crouch: 0,
  lift: 0,
  spin: 0,
};

const clamp01 = (value: number): number => Math.min(1, Math.max(0, value));

const smootherstep = (t: number): number => t * t * t * (t * (t * 6 - 15) + 10);

const bump = (from: number, to: number, y: number): number =>
  y <= from || y >= to
    ? 0
    : Math.sin((Math.PI * (y - from)) / (to - from)) ** 2;

const RAMP_TOP = KICKER.table;

const RAMP_FOOT = KICKER.ramp + KICKER.table;

export const trickStart = (kicker: Kicker): number =>
  kicker.lip - RAMP_FOOT - KICKER.approach;

export const trickEnd = (kicker: Kicker): number =>
  kicker.lip + kicker.air + KICKER.land;

export const airRange = (kicker: Kicker): Range => ({
  end: kicker.lip + kicker.air,
  start: kicker.lip,
});

export const trickAt = (kicker: Kicker, y: number): Trick => {
  if (y <= trickStart(kicker) || y >= trickEnd(kicker)) {
    return NO_TRICK;
  }

  const { air, lip } = kicker;
  const land = lip + air;
  const u = clamp01((y - lip) / air);
  const airborne = y > lip && y < land ? 4 * u * (1 - u) : 0;
  const onRamp = clamp01((y - (lip - RAMP_FOOT)) / KICKER.ramp) ** 2;
  const ramp = y <= lip ? onRamp : 1 - u;
  const grab = bump(lip + air * 0.2, lip + air * 0.8, y);

  return {
    airborne,
    arms: TRICK.arms * grab,
    crouch:
      TRICK.load * bump(trickStart(kicker), lip - RAMP_TOP, y) -
      TRICK.pop *
        bump(lip - RAMP_TOP - KICKER.approach / 2, lip + air * 0.3, y) +
      TRICK.grab * grab +
      TRICK.land * bump(land - air * 0.1, trickEnd(kicker), y),
    lift: TRICK.rampLift * ramp + TRICK.lift * airborne,
    spin: TURN * Math.min(1, smootherstep(u)),
  };
};

const straights = (course: Course): ReadonlyArray<Range> => {
  const cross = crossings(course);

  return course.zones.map((zone) => ({
    end: Math.min(
      zone.bottom,
      ...cross.filter((c) => c.from === zone).map((c) => c.start)
    ),
    start: Math.max(
      zone.top,
      ...cross.filter((c) => c.to === zone).map((c) => c.end)
    ),
  }));
};

export const placeKicker = (
  course: Course,
  range: Range
): Kicker | undefined => {
  const earliest = range.start + KICKER.lead;

  const lips = straights(course).flatMap((straight) => {
    const start = Math.max(straight.start, earliest + KICKER.approach);
    const air = Math.min(KICKER.maxAir, straight.end - start - RAMP_FOOT);
    const lip = start + RAMP_FOOT;

    return air >= KICKER.minAir && lip + air + KICKER.land <= range.end
      ? [{ air, lip }]
      : [];
  });

  const first = lips[0];

  return first === undefined
    ? undefined
    : {
        ...first,
        heading: headingAt(course, first.lip),
        x: xAt(course, first.lip),
      };
};

export type Cells = Readonly<{ width: number; height: number }>;

export const CELL: Cells = { height: 10, width: 6 };

export const KICKER_CAMERA = { height: 0.8 } as const;

export type Grid = Readonly<{
  left: number;
  top: number;
  cols: number;
  rows: number;
}>;

export const kickerGrid = (
  center: Readonly<{ x: number; y: number }>,
  viewport: Readonly<{ width: number; height: number }>
): Grid | undefined => {
  const eye = viewport.height * KICKER_CAMERA.height;
  const length = KICKER.ramp + KICKER.table;
  const reach = Math.hypot(length, KICKER.width) / 2;

  const lean =
    (KICKER.height *
      Math.hypot(
        center.x - viewport.width / 2,
        center.y - viewport.height / 2
      )) /
    Math.max(1, eye - KICKER.height);

  const radius = reach * 1.1 + lean + CELL.height;
  const left = Math.floor((center.x - radius) / CELL.width) * CELL.width;
  const top = Math.floor((center.y - radius) / CELL.height) * CELL.height;
  const cols = Math.ceil((center.x + radius - left) / CELL.width);
  const rows = Math.ceil((center.y + radius - top) / CELL.height);

  const visible =
    left < viewport.width &&
    top < viewport.height &&
    left + cols * CELL.width > 0 &&
    top + rows * CELL.height > 0;

  return visible ? { cols, left, rows, top } : undefined;
};

export const kickerCenter = (kicker: Kicker): Point => ({
  x: kicker.x - (Math.sin(kicker.heading) * RAMP_FOOT) / 2,
  y: kicker.lip - (Math.cos(kicker.heading) * RAMP_FOOT) / 2,
});
