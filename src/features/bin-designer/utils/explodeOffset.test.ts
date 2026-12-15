import { describe, it, expect } from 'vitest';
import { EXPLODE_GAP_MM, explodeOffsetMm } from '@/features/bin-designer/utils/explodeOffset';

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
