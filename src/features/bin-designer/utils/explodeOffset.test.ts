import { describe, it, expect } from 'vitest';
import {
  EXPLODE_GAP_MM,
  explodeOffsetMm,
  pieceShifts,
} from '@/features/bin-designer/utils/explodeOffset';

describe('explodeOffsetMm', () => {
  it('spreads two pieces to -5 mm and +5 mm', () => {
    expect(EXPLODE_GAP_MM).toBe(10);
    expect(explodeOffsetMm(0, 2)).toBe(-5);
    expect(explodeOffsetMm(1, 2)).toBe(5);
  });

  it('keeps a single piece in place', () => {
    expect(explodeOffsetMm(0, 1)).toBe(0);
  });

  it('centres an odd count on the middle piece', () => {
    expect([0, 1, 2].map((i) => explodeOffsetMm(i, 3))).toEqual([-10, 0, 10]);
  });
});

describe('pieceShifts', () => {
  const GRID = [1, 2].flatMap((row) => [1, 2, 3].map((col) => ({ col, row })));

  it('leaves the pieces in place while they are together', () => {
    expect(pieceShifts(GRID, false)).toEqual(GRID.map(() => [0, 0]));
  });

  it('moves them apart about the middle of the bin', () => {
    const shifts = pieceShifts(GRID, true);
    expect(shifts[0]).toEqual([-EXPLODE_GAP_MM, -EXPLODE_GAP_MM / 2]);
    expect(shifts[4]).toEqual([0, EXPLODE_GAP_MM / 2]);
    expect(pieceShifts([], true)).toEqual([]);
  });

  it('moves each piece as far as the lid part above it', () => {
    const lid = [0, 1].map((col) => [explodeOffsetMm(col, 2), explodeOffsetMm(0, 1)]);
    expect(
      pieceShifts(
        [
          { col: 1, row: 1 },
          { col: 2, row: 1 },
        ],
        true
      )
    ).toEqual(lid);
  });
});
