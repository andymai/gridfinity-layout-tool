import { describe, expect, it } from 'vitest';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import type { BinParams, DividerOverride } from '@/shared/types/bin';
import { dividerJogs } from './compartmentDividerSegments';

/** A 2×2 grid, 80 mm across and deep, so each cell is 40 mm and the grid lines meet at 0, 0. */
const grid = (cells: number[], dividerOverrides: DividerOverride[]): BinParams => ({
  ...DEFAULT_BIN_PARAMS,
  compartments: { ...DEFAULT_BIN_PARAMS.compartments, cols: 2, rows: 2, cells, dividerOverrides },
});

const moved = (a: number, b: number, offset: number, rakeDeg?: number): DividerOverride => ({
  compartmentA: a,
  compartmentB: b,
  offsetStart: offset,
  offsetEnd: offset,
  ...(rakeDeg === undefined ? {} : { rakeDeg }),
});

const jogs = (params: BinParams) => dividerJogs(params, 80, 80);

describe('dividerJogs', () => {
  it('joins a wall moved under a merged row to the wall it used to meet', () => {
    // Front row: 0 | 1. Back row: one compartment, 2.
    expect(jogs(grid([0, 1, 2, 2], [moved(0, 2, 5)]))).toEqual([{ x0: 0, y0: 0, x1: 0, y1: 5 }]);
  });

  it('adds nothing where a cross wall already closes the gap', () => {
    expect(jogs(grid([0, 1, 2, 3], [moved(0, 2, 5)]))).toEqual([]);
  });

  it('joins a wall moved the other way, into the row in front', () => {
    // Front row: one compartment, 0. Back row: 1 | 2.
    expect(jogs(grid([0, 0, 1, 2], [moved(0, 1, -5)]))).toEqual([{ x0: 0, y0: -5, x1: 0, y1: 0 }]);
  });

  it('joins a moved wall between columns the same way', () => {
    // Left column: 0 in front, 1 behind. Right column: one compartment, 2.
    expect(jogs(grid([0, 2, 1, 2], [moved(0, 2, 4)]))).toEqual([{ x0: 0, y0: 0, x1: 4, y1: 0 }]);
  });

  it('joins the two moved ends where both pieces moved, by different amounts', () => {
    const params = grid([0, 1, 2, 2], [moved(0, 2, 6), moved(1, 2, 2)]);
    // Both front compartments now reach past the cross wall between them, which ends on the grid line.
    expect(jogs(params)).toEqual([{ x0: 0, y0: 0, x1: 0, y1: 6 }]);
  });

  it('carries the cross wall up to a line whose pieces moved together', () => {
    const params = grid([0, 1, 2, 2], [moved(0, 2, 5), moved(1, 2, 5)]);
    expect(jogs(params)).toEqual([{ x0: 0, y0: 0, x1: 0, y1: 5 }]);
  });

  it('meets a tilted piece at the end that touches the junction', () => {
    const tilted = { compartmentA: 0, compartmentB: 2, offsetStart: 0, offsetEnd: 3 };
    expect(jogs(grid([0, 1, 2, 2], [tilted]))).toEqual([{ x0: 0, y0: 0, x1: 0, y1: 3 }]);
  });

  it('leaves a leaning piece, a wall on its grid line and a grid without moves alone', () => {
    expect(jogs(grid([0, 1, 2, 2], [moved(0, 2, 5, 10)]))).toEqual([]);
    expect(jogs(grid([0, 1, 2, 2], [moved(0, 2, 0)]))).toEqual([]);
    expect(jogs(grid([0, 1, 2, 2], []))).toEqual([]);
  });

  it('leaves a junction alone where the cross wall that would close it moved too', () => {
    // Front row 0 | 1; back row 2 | 3, whose wall moved 3 mm; the 0|2 wall moves 5 mm back.
    expect(jogs(grid([0, 1, 2, 3], [moved(0, 2, 5), moved(2, 3, 3)]))).toEqual([]);
  });

  it('leaves a move past the next grid line alone', () => {
    expect(jogs(grid([0, 1, 2, 2], [moved(0, 2, 40)]))).toEqual([]);
  });
});
