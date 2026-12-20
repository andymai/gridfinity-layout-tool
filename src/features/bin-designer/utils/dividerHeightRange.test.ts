import { describe, it, expect } from 'vitest';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants';
import type { BinParams } from '@/features/bin-designer/types';
import { binDimensions } from '@/shared/utils/binDimensions';
import {
  commitDividerHeight,
  dividerHeightRange,
} from '@/features/bin-designer/utils/dividerHeightRange';

const lipped: BinParams = { ...DEFAULT_BIN_PARAMS, width: 1, depth: 1, height: 3 };
const lipless: BinParams = {
  ...lipped,
  base: { ...lipped.base, stackingLip: false },
};

describe('dividerHeightRange', () => {
  it('reaches the wall top above auto on a lipped bin', () => {
    const range = dividerHeightRange(lipped);
    expect(range.aboveAuto).toBe(true);
    expect(range.max).toBeGreaterThan(range.auto);
    expect(range.max).toBeLessThanOrEqual(binDimensions(lipped).wallHeight);
  });

  it('stops at auto where the grid cells are too narrow for divider walls', () => {
    const merged: BinParams = {
      ...lipped,
      compartments: {
        ...lipped.compartments,
        cols: 12,
        rows: 1,
        cells: [0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1],
        thickness: 1.2,
      },
    };
    const range = dividerHeightRange(merged);
    expect(range.aboveAuto).toBe(false);
    expect(commitDividerHeight(15.7, range)).toBe('auto');
  });

  it('stops at auto without a lip', () => {
    const range = dividerHeightRange(lipless);
    expect(range.aboveAuto).toBe(false);
    expect(range.max).toBe(Math.round(range.auto * 10) / 10);
  });
});

describe('commitDividerHeight', () => {
  it('keeps a typed value above auto on a lipped bin', () => {
    expect(commitDividerHeight(15.7, dividerHeightRange(lipped))).toBe(15.7);
  });

  it('clamps to the range', () => {
    const range = dividerHeightRange(lipped);
    expect(commitDividerHeight(100, range)).toBe(range.max);
    expect(commitDividerHeight(0, range)).toBe(range.min);
  });

  it('snaps to auto at the top without a lip', () => {
    const range = dividerHeightRange(lipless);
    expect(commitDividerHeight(range.max, range)).toBe('auto');
  });
});
