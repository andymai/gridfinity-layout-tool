import { describe, expect, it } from 'vitest';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import type { BinParams, LidConfig, TexturePattern } from '@/shared/types/bin';
import {
  lidReliefHeights,
  lidTopFace,
  planLidRelief,
  resolveLidTexture,
  type LidTexture,
} from './lidTexturePlan';
import { reliefTopInset } from './reliefSolid';

const DEFAULTS = DEFAULT_BIN_PARAMS;

function bin(over: Partial<LidConfig> = {}, rest: Partial<BinParams> = {}): BinParams {
  const lid: LidConfig = {
    ...DEFAULTS.lid,
    enabled: true,
    stackableTop: false,
    topThicknessMm: 2,
    texture: { pattern: 'diamond' },
    ...over,
  };
  return { ...DEFAULTS, width: 2, depth: 1, height: 4, ...rest, lid };
}

function resolved(params: BinParams): LidTexture {
  const texture = resolveLidTexture(params);
  if (!texture) throw new Error('expected a texture');
  return texture;
}

describe('resolveLidTexture', () => {
  it('leaves 0.8 mm of a thin plate, and goes no deeper in a thick one', () => {
    const texture = { pattern: 'ribs', scale: 1 } as const;
    expect(resolved(bin({ texture, topThicknessMm: 1.4 })).depthMm).toBeCloseTo(0.6);
    expect(resolved(bin({ texture, topThicknessMm: 2 })).depthMm).toBeCloseTo(1.2);
    expect(resolved(bin({ texture, topThicknessMm: 5 })).depthMm).toBeCloseTo(1.2);
  });

  it('measures the floor of a tray, which is at least 1.6 mm, and not the whole plate', () => {
    const tray = { ...DEFAULTS.lid.tray, enabled: true, depthMm: 4 };
    const texture = { pattern: 'ribs', scale: 1 } as const;
    expect(resolved(bin({ tray, texture, topThicknessMm: 0.8 })).depthMm).toBeCloseTo(0.8);
  });

  it.each<[string, Partial<LidConfig>, Partial<BinParams>]>([
    ['no texture', { texture: undefined }, {}],
    ['the lid off', { enabled: false }, {}],
    ['a plate of the usual 0.8 mm', { topThicknessMm: 0.8 }, {}],
    ['a stack grid on top', { stackableTop: true, stackLipOnly: false }, {}],
    [
      'a baseplate that is glued on top',
      { stackableTop: true, stackLipOnly: true, separateStackPlate: true },
      {},
    ],
    ['no stacking lip, so no lid', {}, { base: { ...DEFAULTS.base, stackingLip: false } }],
  ])('is null with %s', (_name, over, rest) => {
    expect(resolveLidTexture(bin(over, rest))).toBeNull();
  });
});

describe('lidTopFace', () => {
  it('is the whole top of a plain lid, and moves with an uneven overhang', () => {
    expect(lidTopFace(bin())).toEqual({
      widthMm: 83.5,
      depthMm: 41.5,
      centerX: 0,
      centerY: 0,
      topZ: 0,
    });
    const overhang = { left: 8, right: 0, front: 0, back: 4 };
    expect(lidTopFace(bin({}, { overhang }))).toMatchObject({
      widthMm: 91.5,
      depthMm: 45.5,
      centerX: -4,
      centerY: 2,
    });
  });

  it('is the floor inside the rim of a tray, and inside a stacking lip', () => {
    const tray = { enabled: true, depthMm: 4, wallMm: 2 };
    expect(lidTopFace(bin({ tray }))).toMatchObject({ widthMm: 79.5, depthMm: 37.5, topZ: -4 });
    const lip = lidTopFace(bin({ stackableTop: true, stackLipOnly: true }));
    expect(lip?.topZ).toBe(0);
    expect(lip?.widthMm).toBeLessThan(79);
  });

  it('leaves out the two edges that a sliding lid runs on, on each entry side', () => {
    const slide = (entrySide: 'front' | 'left') => {
      const config = {
        placement: 'recessed',
        entrySide,
        clearanceMm: 0.25,
        pull: 'notch',
      } as const;
      const face = lidTopFace(
        bin({ attachment: 'slide', slide: { ...config, detent: true } }, { width: 2, depth: 2 })
      );
      if (!face) throw new Error('expected a plate');
      return face;
    };
    const [front, left] = [slide('front'), slide('left')];
    expect(front.widthMm).toBeLessThan(front.depthMm);
    expect(front.centerY).toBeLessThan(0);
    expect([left.widthMm, left.depthMm]).toEqual([front.depthMm, front.widthMm]);
    expect(left.centerX).toBeCloseTo(front.centerY);
  });
});

describe('lidReliefHeights', () => {
  it.each<[TexturePattern, number]>([
    ['diamond', 0],
    ['diamond', 1],
    ['ribs', 0],
    ['ribs', 1],
  ])('leaves a strip of 0.8 mm between two %s of size %d', (pattern, scale) => {
    const texture = resolved(bin({ texture: { pattern, scale } }));
    const { bottomZ, padZ, topZ } = lidReliefHeights(texture);
    expect(topZ).toBe(texture.depthMm);
    expect(bottomZ).toBeLessThan(padZ);
    const slope = reliefTopInset(pattern) * texture.sizeMm;
    expect((2 * slope * -padZ) / (topZ - padZ)).toBeCloseTo(0.8);
  });
});

describe('planLidRelief', () => {
  it('fills the face up to its border', () => {
    const params = bin();
    const face = lidTopFace(params);
    const plan = face && planLidRelief(resolved(params), face, { obstacles: [] });
    if (!plan) throw new Error('expected a plan');
    expect(plan.x0).toBeCloseTo(-83.5 / 2 + 1.5);
    expect(plan.y0).toBeCloseTo(-41.5 / 2 + 1.5);
    const squares = plan.runs.reduce((sum, { length }) => sum + length, 0);
    expect((squares * 2 * plan.rx * plan.ry) / (80.5 * 38.5)).toBeGreaterThan(0.85);
  });
});
