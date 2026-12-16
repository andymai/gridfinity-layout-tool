import { describe, expect, it } from 'vitest';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants';
import { lidOuterFootprint } from './lidOuterFootprint';

const BIN = { ...DEFAULT_BIN_PARAMS, width: 3, depth: 2, gridUnitMm: 42, gridUnitMmY: undefined };
const OVERHANG = { left: 5, right: 1, front: 0, back: 3, feet: false };

describe('lidOuterFootprint', () => {
  it('sits a clearance inside the grid on every side', () => {
    expect(lidOuterFootprint(BIN)).toMatchObject({
      widthMm: 125.5,
      depthMm: 83.5,
      offsetX: 0,
      offsetY: 0,
    });
    expect(lidOuterFootprint({ ...BIN, gridUnitMmY: 50 }).depthMm).toBe(99.5);
  });

  it('grows with the overhang, and moves toward the side that has more', () => {
    expect(lidOuterFootprint({ ...BIN, overhang: OVERHANG })).toEqual({
      widthMm: 131.5,
      depthMm: 86.5,
      addW: 6,
      addD: 3,
      offsetX: -2,
      offsetY: 1.5,
    });
  });

  it('takes no overhang on a custom shape', () => {
    const cells = new Array<0 | 1>(24).fill(1);
    cells[23] = 0;
    const cellMask = { cols: 6, rows: 4, cells };
    expect(lidOuterFootprint({ ...BIN, overhang: OVERHANG, cellMask }).widthMm).toBe(125.5);
  });
});
