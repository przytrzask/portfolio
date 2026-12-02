import * as fc from "fast-check";
import { describe, expect, test } from "vitest";

import {
  BLANK,
  EDGE,
  FILL,
  type Pixels,
  rasterize,
} from "../src/rider/ascii.ts";

const GLYPHS = new Set<string>([BLANK, ...FILL, ...Object.values(EDGE)]);

const size = fc.record({
  cols: fc.integer({ max: 40, min: 1 }),
  rows: fc.integer({ max: 30, min: 1 }),
});

const filled = (cols: number, rows: number, rgba: ReadonlyArray<number>) =>
  Uint8Array.from(
    { length: cols * rows * 4 },
    (_, index) => rgba[index % 4] ?? 0
  );

const pixels = size.chain(({ cols, rows }) =>
  fc.record({
    color: fc.uint8Array({
      maxLength: cols * rows * 4,
      minLength: cols * rows * 4,
    }),
    cols: fc.constant(cols),
    normal: fc.uint8Array({
      maxLength: cols * rows * 4,
      minLength: cols * rows * 4,
    }),
    rows: fc.constant(rows),
  })
);

describe("rasterize", () => {
  test("gives one glyph per pixel, all from the piste set", () => {
    fc.assert(
      fc.property(pixels, (subject) => {
        const cells = rasterize(subject);

        expect(cells).toHaveLength(subject.rows);

        for (const row of cells) {
          expect(row).toHaveLength(subject.cols);

          for (const cell of row) {
            expect(GLYPHS.has(cell.glyph)).toBe(true);
          }
        }
      })
    );
  });

  test("leaves empty snow blank", () => {
    fc.assert(
      fc.property(size, ({ cols, rows }) => {
        const empty = filled(cols, rows, [0, 0, 0, 0]);
        const cells = rasterize({ color: empty, cols, normal: empty, rows });

        expect(cells.flat().every((cell) => cell.glyph === BLANK)).toBe(true);
      })
    );
  });

  test("fills a flat surface by its light, with no edges inside it", () => {
    const cols = 6;
    const rows = 4;
    const normal = filled(cols, rows, [128, 255, 128, 255]);

    const fill = (light: number) =>
      rasterize({
        color: filled(cols, rows, [light, light, light, 255]),
        cols,
        normal,
        rows,
      } satisfies Pixels)
        .flat()
        .map((cell) => cell.glyph);

    expect(new Set(fill(0))).toEqual(new Set([FILL.at(-1)]));
    expect(new Set(fill(255))).toEqual(new Set([FILL[0]]));
  });

  test("draws an edge where two faces meet", () => {
    const cols = 4;
    const rows = 2;

    const normal = Uint8Array.from({ length: cols * rows * 4 }, (_, index) => {
      const x = Math.floor(index / 4) % cols;

      return x < 2
        ? ([255, 128, 128, 255][index % 4] ?? 0)
        : ([0, 128, 128, 255][index % 4] ?? 0);
    });

    const cells = rasterize({
      color: filled(cols, rows, [200, 200, 200, 255]),
      cols,
      normal,
      rows,
    });

    expect(cells.every((row) => row[1]?.glyph === EDGE.down)).toBe(true);
  });
});
