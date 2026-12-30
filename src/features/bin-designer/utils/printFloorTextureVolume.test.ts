import { describe, expect, it } from 'vitest';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants/defaults';
import type { BinParams } from '@/features/bin-designer/types';
import { textureShape } from '@/shared/utils/floorTexturePlan';
import { estimatePrint } from './printEstimates';

const BIN: BinParams = { ...DEFAULT_BIN_PARAMS, width: 2, depth: 2, height: 6 };

const added = (over: Partial<BinParams> = {}, texture: BinParams['floorTexture'] = RIBS): number =>
  estimatePrint({ ...BIN, ...over, floorTexture: texture }).volumeMm3 -
  estimatePrint({ ...BIN, ...over }).volumeMm3;
const RIBS = { pattern: 'ribs' } as const;

describe('floor texture in the print estimate', () => {
  it('adds less than a full layer of its own height', () => {
    const innerMm = 2 * BIN.gridUnitMm - 0.5 - 2 * BIN.wallThickness;
    const full = innerMm ** 2 * textureShape(RIBS).heightMm;
    expect(added()).toBeGreaterThan(full * 0.4);
    expect(added()).toBeLessThan(full);
    expect(added({}, { pattern: 'diamond' })).toBeLessThan(added());
  });

  it('adds nothing in a bin that cannot carry it', () => {
    expect(added({ base: { ...BIN.base, solid: true } })).toBe(0);
  });

  it.each<[string, Partial<BinParams>]>([
    ['a scoop', { scoop: { ...BIN.scoop, enabled: true } }],
    ['an interior fillet', { interiorFilletMm: 6 }],
    ['drainage holes', { floorPattern: { enabled: true, pattern: 'honeycomb', scale: 0.5 } }],
  ])('counts less of it beside %s', (_name, over) => {
    expect(added(over)).toBeGreaterThan(0);
    expect(added(over)).toBeLessThan(added() * 0.95);
  });
});
