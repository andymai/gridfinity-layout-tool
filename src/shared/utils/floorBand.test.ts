import { describe, expect, it } from 'vitest';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import type { BinParams, BottomAccentConfig } from '@/shared/types/bin';
import { withStoreSyncs } from './derivedParams';
import { accentBandMaxMm, floorTopMm, withFloorBand } from './floorBand';
import { resolveBinFloorMm } from './slotMath';
import { textureShape } from './textureShape';

const { base, compartments, featureColors } = DEFAULT_BIN_PARAMS;

const bin = (over: Partial<BinParams> = {}): BinParams => ({
  ...DEFAULT_BIN_PARAMS,
  height: 4,
  ...over,
});

const FOLLOWING: BottomAccentConfig = {
  enabled: true,
  heightMm: 2,
  color: '#222222',
  heightMode: 'floor',
};
const banded = (over: Partial<BinParams> = {}, band: BottomAccentConfig = FOLLOWING): BinParams =>
  bin({ ...over, featureColors: { ...featureColors, bottomAccent: band } });
const heightOf = (params: BinParams): number | undefined =>
  withStoreSyncs(params).featureColors.bottomAccent?.heightMm;

describe('floorTopMm', () => {
  it('counts the feet that are part of the body, the floor and its texture', () => {
    const floor = resolveBinFloorMm(bin());
    const feet = (floorTopMm(bin()) ?? 0) - floor;
    expect(feet).toBeGreaterThan(4);
    const flat = { ...base, style: 'flat' } as const;
    expect(floorTopMm(bin({ base: flat }))).toBeCloseTo(resolveBinFloorMm(bin({ base: flat })), 5);
    const floorTexture = { pattern: 'ribs', scale: 1 } as const;
    expect(floorTopMm(bin({ floorTexture }))).toBeCloseTo(
      feet + floor + textureShape(floorTexture).heightMm,
      5
    );
  });

  it('takes the lowest of the raised floors', () => {
    const plain = floorTopMm(bin()) ?? 0;
    const split = { ...compartments, cols: 2, rows: 1, cells: [0, 1] };
    const raised = (floorRaises: number[]) =>
      (floorTopMm(bin({ compartments: { ...split, floorRaises } })) ?? 0) - plain;
    expect(raised([5])).toBeCloseTo(0, 5);
    expect(raised([5, 3])).toBeCloseTo(3, 5);
  });

  it('is null where no level floor closes the bin', () => {
    expect(floorTopMm(bin({ style: 'solid', base: { ...base, solid: true } }))).toBeNull();
    expect(floorTopMm(bin({ base: { ...base, tile: true } }))).toBeNull();
    expect(floorTopMm(bin({ base: { ...base, lightweight: true } }))).toBeNull();
    expect(floorTopMm(bin({ slant: { angleDeg: 15, side: 'front' } }))).toBeNull();
  });
});

describe('withFloorBand', () => {
  it('leaves a band with a fixed height, and a design without a band, as they are', () => {
    const { heightMode: _heightMode, ...fixed } = FOLLOWING;
    for (const params of [bin(), banded({}, fixed)]) expect(withFloorBand(params)).toBe(params);
  });

  it('follows the floor through each change of the bin', () => {
    const plain = heightOf(banded());
    expect(plain).toBe(floorTopMm(bin()));
    expect(heightOf(banded({ floorTexture: { pattern: 'diamond' } }))).toBeGreaterThan(plain ?? 0);
    expect(heightOf(banded({ base: { ...base, lowProfile: true } }))).toBeLessThan(plain ?? 0);
  });

  it('keeps the last height and the mode while the bin has no floor', () => {
    const solid = withStoreSyncs(banded({ style: 'solid', base: { ...base, solid: true } }));
    expect(solid.featureColors.bottomAccent).toEqual(FOLLOWING);
  });

  it('follows again after a time as a lower bin with no floor', () => {
    const solid = { style: 'solid', base: { ...base, solid: true } } as const;
    const tall = withStoreSyncs(banded({ floorTexture: { pattern: 'diamond' } }));
    const low = withStoreSyncs({ ...tall, ...solid, height: 1 });
    expect(low.featureColors.bottomAccent).toEqual({
      ...FOLLOWING,
      heightMm: accentBandMaxMm(low),
    });
    const { style } = DEFAULT_BIN_PARAMS;
    expect(heightOf({ ...low, height: 4, style, base })).toBe(heightOf(tall));
  });

  it('never stands taller than the bin', () => {
    const low = banded({ height: 1, floorTexture: { pattern: 'diamond', scale: 1 } });
    expect(heightOf(low)).toBeLessThanOrEqual(accentBandMaxMm(low));
  });

  it('settles after one pass', () => {
    const once = withFloorBand(banded());
    expect(withFloorBand(once)).toBe(once);
  });
});

describe('accentBandMaxMm', () => {
  it('counts the wall collar, and stays a number for a corrupt size', () => {
    expect(accentBandMaxMm(bin({ extraWallHeightMm: 3 }))).toBe(accentBandMaxMm(bin()) + 3);
    expect(accentBandMaxMm(bin({ height: Number.NaN }))).toBe(1);
  });
});
