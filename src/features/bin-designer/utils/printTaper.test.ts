import { describe, expect, it } from 'vitest';
import { taperBandLevels, taperInsetAt, type ResolvedTaper } from '@/shared/utils/overhang';
import { taperedWalls } from './printTaper';

const taper = (profile: ResolvedTaper['profile']): ResolvedTaper => ({
  profile,
  bandHeight: 10,
  left: 8,
  right: 4,
  front: 0,
  back: 0,
});

describe('taperedWalls', () => {
  it('stands on the worker sections, and straight between them', () => {
    const fillet = taper('fillet');
    const levels = taperBandLevels(fillet, 40, 1.2);
    const { insetsAt } = taperedWalls(fillet, 40, 1.2);
    for (const z of levels) {
      expect(insetsAt(z).left).toBeCloseTo(taperInsetAt(fillet, 8, z, 40), 9);
    }
    const [, low, high] = levels;
    expect(insetsAt((low + high) / 2).left).toBeCloseTo(
      (insetsAt(low).left + insetsAt(high).left) / 2,
      9
    );
  });

  it('takes nothing off above the band, or without a taper', () => {
    expect(taperedWalls(taper('fillet'), 40, 1.2).relief(80, 60, 10, 40)).toBe(0);
    expect(taperedWalls(null, 40, 1.2).relief(80, 60, 0, 40)).toBe(0);
  });

  it('takes two wedges off a chamfered pair of walls', () => {
    const { relief } = taperedWalls(taper('chamfer'), 40, 1.2);
    expect(relief(80, 60, 0, 40)).toBeCloseTo(((8 + 4) / 2) * 10 * 60, 6);
  });
});
