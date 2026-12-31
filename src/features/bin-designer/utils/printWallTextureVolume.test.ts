import { describe, expect, it } from 'vitest';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants/defaults';
import type { BinParams } from '@/features/bin-designer/types';
import { estimatePrint } from './printEstimates';

const BIN: BinParams = {
  ...DEFAULT_BIN_PARAMS,
  width: 2,
  depth: 2,
  height: 6,
  wallThickness: 2,
};
const RIBS: BinParams['wallTexture'] = { pattern: 'ribs' };

const cut = (over: Partial<BinParams> = {}, wallTexture = RIBS): number =>
  estimatePrint({ ...BIN, ...over }).volumeMm3 -
  estimatePrint({ ...BIN, ...over, wallTexture }).volumeMm3;

describe('wall texture in the print estimate', () => {
  it('takes away less than a layer of its own depth, and more for diamonds', () => {
    const area = 4 * (2 * BIN.gridUnitMm) * (BIN.height * BIN.heightUnitMm);
    expect(cut()).toBeGreaterThan(area * 0.2);
    expect(cut()).toBeLessThan(area * 0.925);
    expect(cut({}, { pattern: 'diamond' })).toBeGreaterThan(cut());
  });

  it('counts only the walls that are on', () => {
    const sides = { left: true, right: false, front: false, back: false };
    expect(cut({}, { pattern: 'ribs', sides })).toBeCloseTo(cut() / 4, -1);
  });

  it.each<[string, Partial<BinParams>]>([
    ['a low front', { lowFront: { side: 'back', heightMm: 20, angleDeg: 45 } }],
    ['wall cutouts', { walls: { ...BIN.walls, enabled: true } }],
    [
      'a hole pattern on one wall',
      {
        wallPattern: {
          ...BIN.wallPattern,
          enabled: true,
          sides: { left: true, right: false, front: false, back: false },
        },
      },
    ],
  ])('counts less of it beside %s', (_name, over) => {
    expect(cut(over)).toBeGreaterThan(0);
    expect(cut(over)).toBeLessThan(cut() * 0.95);
  });

  it('gives less weight to a texture in a thick wall, which has infill behind it', () => {
    const grams = (over: Partial<BinParams>): number =>
      estimatePrint({ ...BIN, ...over }).gramsFilament -
      estimatePrint({ ...BIN, ...over, wallTexture: RIBS }).gramsFilament;
    expect(grams({ wallThickness: 8 })).toBeGreaterThan(0);
    expect(grams({ wallThickness: 8 })).toBeLessThan(grams({}));
  });
});
