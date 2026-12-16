import { describe, expect, it } from 'vitest';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants';
import type { BinParams } from '@/features/bin-designer/types';
import { dividerCrossings, patternedDividerLength } from './printPatternSavings';

const withCells = (cols: number, rows: number, cells: number[]): BinParams => ({
  ...DEFAULT_BIN_PARAMS,
  compartments: { cols, rows, thickness: 1.2, cells },
});

describe('dividers of a compartment grid', () => {
  it.each<[string, number[], number, number]>([
    ['one compartment', [0, 0, 0, 0], 0, 0],
    ['a straight divider', [0, 1, 0, 1], 80, 0],
    ['a T', [0, 1, 2, 2], 100 + 40, 0.5],
    ['an L', [0, 1, 1, 1], 50 + 40, 0],
    ['a cross', [0, 1, 2, 3], 100 + 80, 1],
  ])('measures %s', (_name, cells, length, crossings) => {
    const params = withCells(2, 2, cells);
    expect(patternedDividerLength(params, 100, 80)).toBeCloseTo(length, 9);
    const counted = dividerCrossings(params, 100, 80).reduce((sum, { share }) => sum + share, 0);
    expect(counted).toBe(crossings);
  });

  it('measures an angled divider along the wall, and leaves out a leaning one', () => {
    const tilted = (rakeDeg?: number): BinParams => {
      const { compartments, ...rest } = withCells(2, 1, [0, 1]);
      const override = { compartmentA: 0, compartmentB: 1, offsetStart: -30, offsetEnd: 30 };
      return {
        ...rest,
        compartments: { ...compartments, dividerOverrides: [{ ...override, rakeDeg }] },
      };
    };
    expect(patternedDividerLength(tilted(), 100, 80)).toBeCloseTo(100, 9);
    expect(patternedDividerLength(tilted(10), 100, 80)).toBe(0);
  });

  it('places every crossing of a larger grid', () => {
    const params = withCells(3, 3, [0, 1, 2, 3, 4, 5, 6, 7, 8]);
    const at = dividerCrossings(params, 90, 60).map(({ x, y }) => [x, y].map(Math.round));
    expect(at).toEqual([
      [-15, -10],
      [15, -10],
      [-15, 10],
      [15, 10],
    ]);
  });
});
