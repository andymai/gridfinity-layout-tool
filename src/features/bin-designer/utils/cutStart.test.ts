import { describe, expect, it } from 'vitest';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants/defaults';
import { cutStart } from './cutStart';

const bin = (over: { width?: number; depth?: number; cols?: number; rows?: number }) => ({
  ...DEFAULT_BIN_PARAMS,
  width: over.width ?? 1,
  depth: over.depth ?? 1,
  compartments: { ...DEFAULT_BIN_PARAMS.compartments, cols: over.cols ?? 1, rows: over.rows ?? 1 },
});

describe('cutStart', () => {
  it('goes through the middle foot of an odd number of units', () => {
    expect(cutStart(bin({ width: 3, depth: 1 }))).toEqual({ x: 63, y: 21 });
  });

  it('goes through a foot beside the middle of an even number, and keeps the larger part', () => {
    expect(cutStart(bin({ width: 2, depth: 2 }))).toEqual({ x: 63, y: 21 });
  });

  it('goes through the pockets when a divider runs over every foot', () => {
    const { x, y } = cutStart(bin({ width: 1, depth: 2, cols: 2, rows: 4 }));
    expect([10.5, 31.5]).toContain(x);
    expect([31.5, 52.5]).toContain(y);
  });

  it('takes the pocket nearest the middle in a bin smaller than one unit', () => {
    expect(cutStart(bin({ width: 0.5 })).x).toBe(10.5);
  });
});
