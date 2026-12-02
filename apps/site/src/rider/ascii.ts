export type Tone = "edge" | "fill" | "blank";

export type Cell = Readonly<{ glyph: string; tone: Tone }>;

export type Pixels = Readonly<{
  cols: number;
  rows: number;
  color: Uint8Array;
  normal: Uint8Array;
}>;

export const FILL = ["░", "▒", "▒", "▓", "█"] as const;

export const EDGE = { across: "─", down: "│", fall: "╲", rise: "╱" } as const;

export const BLANK = " ";

export const ASCII = { dark: 0.7, edge: 0.55 } as const;

const FLAT = [0.5, 1, 0.5, 0] as const;

type Sample = readonly [number, number, number, number];

const at = (data: Uint8Array, pixels: Pixels, x: number, y: number): Sample => {
  const col = Math.min(pixels.cols - 1, Math.max(0, x));
  const row = Math.min(pixels.rows - 1, Math.max(0, y));
  const index = ((pixels.rows - 1 - row) * pixels.cols + col) * 4;

  return [
    (data[index] ?? 0) / 255,
    (data[index + 1] ?? 0) / 255,
    (data[index + 2] ?? 0) / 255,
    (data[index + 3] ?? 0) / 255,
  ];
};

const normalAt = (pixels: Pixels, x: number, y: number): Sample => {
  const sample = at(pixels.normal, pixels, x, y);

  return sample[3] === 0 ? FLAT : sample;
};

const distance = (a: Sample, b: Sample): number =>
  Math.abs(a[0] - b[0]) +
  Math.abs(a[1] - b[1]) +
  Math.abs(a[2] - b[2]) +
  Math.abs(a[3] - b[3]) * 2;

const luma = ([r, g, b, a]: Sample): number =>
  1 - a + a * (0.2126 * r + 0.7152 * g + 0.0722 * b);

const edgeGlyph = (
  pixels: Pixels,
  x: number,
  y: number
): string | undefined => {
  const here = normalAt(pixels, x, y);
  const across = distance(normalAt(pixels, x + 1, y), here) > ASCII.edge;
  const down = distance(normalAt(pixels, x, y + 1), here) > ASCII.edge;

  if (across && down) {
    return distance(normalAt(pixels, x + 1, y + 1), here) <
      distance(normalAt(pixels, x - 1, y + 1), here)
      ? EDGE.fall
      : EDGE.rise;
  }

  return across ? EDGE.down : down ? EDGE.across : undefined;
};

const fillGlyph = (shade: number): string =>
  FILL[
    Math.min(
      FILL.length - 1,
      Math.floor(
        Math.min(1, Math.max(0, (1 - shade) / ASCII.dark)) * FILL.length
      )
    )
  ] ?? BLANK;

export const rasterize = (pixels: Pixels): ReadonlyArray<ReadonlyArray<Cell>> =>
  Array.from({ length: pixels.rows }, (_row, y) =>
    Array.from({ length: pixels.cols }, (_col, x): Cell => {
      const edge = edgeGlyph(pixels, x, y);

      if (edge !== undefined) {
        return { glyph: edge, tone: "edge" };
      }

      const color = at(pixels.color, pixels, x, y);

      return color[3] === 0
        ? { glyph: BLANK, tone: "blank" }
        : { glyph: fillGlyph(luma(color)), tone: "fill" };
    })
  );

export const RAMP = [".", ":", "-", "=", "+", "*", "#", "%", "@"] as const;

const rampGlyph = (shade: number): string =>
  RAMP[
    Math.min(
      RAMP.length - 1,
      Math.floor(
        Math.min(1, Math.max(0, (1 - shade) / ASCII.dark)) * RAMP.length
      )
    )
  ] ?? BLANK;

export const rasterizeRamp = (
  pixels: Pixels
): ReadonlyArray<ReadonlyArray<Cell>> =>
  Array.from({ length: pixels.rows }, (_row, y) =>
    Array.from({ length: pixels.cols }, (_col, x): Cell => {
      const color = at(pixels.color, pixels, x, y);

      return color[3] === 0
        ? { glyph: BLANK, tone: "blank" }
        : { glyph: rampGlyph(luma(color)), tone: "edge" };
    })
  );
