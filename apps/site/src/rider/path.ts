export type Side = "left" | "right";

export type Zone = Readonly<{ top: number; bottom: number; side: Side }>;

export type Course = Readonly<{ zones: ReadonlyArray<Zone>; width: number }>;

export type Range = Readonly<{ start: number; end: number }>;

export type Point = Readonly<{ x: number; y: number }>;

export type Keyframes = Readonly<{
  distances: ReadonlyArray<number>;
  times: ReadonlyArray<number>;
}>;

export const RIDER_SCREEN_Y = 0.36;

export const CARVE_PERIOD = 190;

export const CARVE_AMPLITUDE = 0.07;

export const LANE: Readonly<Record<Side, number>> = { left: 0.8, right: 0.2 };

export const TRACK_OFFSET = 7;

const SAMPLE_STEP = 8;

const NORMAL_SPAN = 4;

const MAX_KEYFRAMES = 160;

export const MAX_TANGENT = 2;

export const CROSS_SLOPE = 3;

export const CROSS_ROOM = 0.25;

const clamp01 = (value: number): number => Math.min(1, Math.max(0, value));

const laneX = (course: Course, side: Side): number => course.width * LANE[side];

const amplitude = (course: Course): number => course.width * CARVE_AMPLITUDE;

const carveX = (course: Course, zone: Zone, y: number): number =>
  laneX(course, zone.side) +
  amplitude(course) * Math.sin((y - zone.top) / CARVE_PERIOD);

const carveSlope = (course: Course, zone: Zone, y: number): number =>
  (amplitude(course) / CARVE_PERIOD) * Math.cos((y - zone.top) / CARVE_PERIOD);

const tangent = (course: Course, slope: number, span: number): number => {
  const limit = amplitude(course) * MAX_TANGENT;

  return Math.min(limit, Math.max(-limit, slope * span));
};

const borrow = (course: Course, from: Zone, to: Zone, zone: Zone): number => {
  const wanted = Math.min(
    MAX_TANGENT * CARVE_PERIOD,
    (Math.abs(laneX(course, to.side) - laneX(course, from.side)) +
      amplitude(course)) /
      CROSS_SLOPE
  );

  return Math.min(
    (zone.bottom - zone.top) * CROSS_ROOM,
    Math.max(0, (wanted - (to.top - from.bottom)) / 2)
  );
};

export type Crossing = Range & Readonly<{ from: Zone; to: Zone }>;

const crossingCache = new WeakMap<Course, ReadonlyArray<Crossing>>();

const computeCrossings = (course: Course): ReadonlyArray<Crossing> =>
  course.zones.slice(1).flatMap((to, index) => {
    const from = course.zones[index];

    return from === undefined
      ? []
      : [
          {
            end: to.top + borrow(course, from, to, to),
            from,
            start: from.bottom - borrow(course, from, to, from),
            to,
          },
        ];
  });

export const crossings = (course: Course): ReadonlyArray<Crossing> => {
  const cached = crossingCache.get(course);

  if (cached !== undefined) {
    return cached;
  }

  const computed = computeCrossings(course);

  crossingCache.set(course, computed);

  return computed;
};

const crossX = (course: Course, crossing: Crossing, y: number): number => {
  const { end, from, start, to } = crossing;
  const span = end - start;
  const t = clamp01((y - start) / span);
  const t2 = t * t;
  const t3 = t2 * t;
  const startX = carveX(course, from, start);
  const endX = carveX(course, to, end);

  const startTangent = tangent(course, carveSlope(course, from, start), span);

  const endTangent = tangent(course, carveSlope(course, to, end), span);

  return (
    (2 * t3 - 3 * t2 + 1) * startX +
    (t3 - 2 * t2 + t) * startTangent +
    (3 * t2 - 2 * t3) * endX +
    (t3 - t2) * endTangent
  );
};

export const xAt = (course: Course, y: number): number => {
  const { zones } = course;
  const index = zones.findIndex((zone) => y <= zone.bottom);
  const zone = zones[index === -1 ? zones.length - 1 : index];

  if (zone === undefined) {
    return course.width / 2;
  }

  const crossing = crossings(course).find(
    (candidate) => y > candidate.start && y < candidate.end
  );

  return crossing === undefined
    ? carveX(course, zone, y)
    : crossX(course, crossing, y);
};

export const headingAt = (course: Course, y: number): number =>
  Math.atan2(
    xAt(course, y + NORMAL_SPAN) - xAt(course, y - NORMAL_SPAN),
    NORMAL_SPAN * 2
  );

export const TURN = { full: 0.0025, span: 40 } as const;

export const PLANT = { firm: 0.25, span: 60 } as const;

export const turnAt = (course: Course, y: number): number =>
  (headingAt(course, y + TURN.span) - headingAt(course, y - TURN.span)) /
  (TURN.span * 2);

export const plantAt = (course: Course, y: number): number => {
  const before = turnAt(course, y - PLANT.span);
  const after = turnAt(course, y + PLANT.span);

  const switching =
    before * after < 0
      ? Math.min(Math.abs(before), Math.abs(after)) / (TURN.full * PLANT.firm)
      : 0;

  const strength = Math.min(1, switching);

  return Math.sign(after) * strength * strength * (3 - 2 * strength);
};

export type Rider = Point &
  Readonly<{ heading: number; turn: number; plant: number }>;

export const riderY = (
  scrollY: number,
  viewportHeight: number,
  pageTop: number
): number => scrollY + viewportHeight * RIDER_SCREEN_Y - pageTop;

export const riderAt = (
  course: Course,
  scrollY: number,
  viewportHeight: number,
  pageTop: number
): Rider => {
  const y = riderY(scrollY, viewportHeight, pageTop);

  return {
    heading: headingAt(course, y),
    plant: plantAt(course, y),
    turn: turnAt(course, y),
    x: xAt(course, y),
    y,
  };
};

export const riderRange = (
  documentHeight: number,
  viewportHeight: number,
  pageTop: number,
  drop = 0
): Range => {
  const start = riderY(drop, viewportHeight, pageTop);
  const end = riderY(documentHeight - viewportHeight, viewportHeight, pageTop);

  return { end: Math.max(start, end), start };
};

const sampleYs = (range: Range): ReadonlyArray<number> => {
  const steps = Math.max(1, Math.ceil((range.end - range.start) / SAMPLE_STEP));

  return Array.from(
    { length: steps + 1 },
    (_, step) => range.start + ((range.end - range.start) * step) / steps
  );
};

export const samplePath = (
  course: Course,
  range: Range,
  offset = 0
): ReadonlyArray<Point> =>
  sampleYs(range).map((y) => {
    const x = xAt(course, y);
    const dx = xAt(course, y + NORMAL_SPAN) - xAt(course, y - NORMAL_SPAN);
    const dy = NORMAL_SPAN * 2;
    const length = Math.hypot(dx, dy);

    return {
      x: x + (offset * dy) / length,
      y: y - (offset * dx) / length,
    };
  });

const format = (value: number): string => value.toFixed(1);

export const pathD = (points: ReadonlyArray<Point>): string =>
  points
    .map(
      (point, index) =>
        `${index === 0 ? "M" : "L"}${format(point.x)} ${format(point.y)}`
    )
    .join(" ");

const arcLengths = (points: ReadonlyArray<Point>): ReadonlyArray<number> =>
  points.reduce<Array<number>>((lengths, point, index) => {
    const before = points[index - 1];
    const total = lengths.at(-1) ?? 0;

    lengths.push(
      before === undefined
        ? 0
        : total + Math.hypot(point.x - before.x, point.y - before.y)
    );

    return lengths;
  }, []);

const keyframeIndexes = (count: number): ReadonlyArray<number> => {
  const frames = Math.min(count, MAX_KEYFRAMES);

  return frames < 2
    ? [0, 0]
    : Array.from({ length: frames }, (_, frame) =>
        Math.round(((count - 1) * frame) / (frames - 1))
      );
};

const runKeyframes = (
  center: ReadonlyArray<Point>,
  along: ReadonlyArray<Point>
): Keyframes => {
  const lengths = arcLengths(along);
  const total = lengths.at(-1) ?? 0;
  const first = center[0]?.y ?? 0;
  const span = (center.at(-1)?.y ?? first) - first;
  const indexes = keyframeIndexes(Math.min(center.length, along.length));

  return {
    distances: indexes.map((index, frame) =>
      total === 0
        ? frame / (indexes.length - 1)
        : clamp01((lengths[index] ?? 0) / total)
    ),
    times: indexes.map((index, frame) =>
      span === 0
        ? frame / (indexes.length - 1)
        : clamp01(((center[index]?.y ?? first) - first) / span)
    ),
  };
};

export const runStart = (
  lead: number,
  center: ReadonlyArray<Point>
): number => {
  const first = center[0]?.y ?? 0;
  const span = (center.at(-1)?.y ?? first) - first;

  return lead <= 0 ? 0 : clamp01(lead / (lead + span));
};

export const keyframes = (
  center: ReadonlyArray<Point>,
  along: ReadonlyArray<Point> = center,
  lead = 0
): Keyframes => {
  const run = runKeyframes(center, along);
  const start = runStart(lead, center);

  return start === 0
    ? run
    : {
        distances: [0, ...run.distances],
        times: [0, ...run.times.map((time) => start + (1 - start) * time)],
      };
};
