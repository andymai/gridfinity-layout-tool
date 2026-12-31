import { describe, expect, it } from 'vitest';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants/defaults';
import type { BinParams } from '../types';
import { textureStepMb, withoutTexture } from './stepTexture';

const bin = (over: Partial<BinParams> = {}): BinParams => ({
  ...DEFAULT_BIN_PARAMS,
  width: 2,
  depth: 2,
  floorTexture: { pattern: 'diamond' },
  ...over,
});

const size = (params: BinParams): number => textureStepMb(params) ?? 0;

describe('textureStepMb', () => {
  it('is nothing for a bin whose floor carries no texture', () => {
    expect(textureStepMb(bin({ floorTexture: undefined }))).toBeNull();
    const base = { ...DEFAULT_BIN_PARAMS.base, solid: true };
    expect(textureStepMb(bin({ base }))).toBeNull();
  });

  it('grows with the floor, with a finer texture, and with drainage holes', () => {
    const usual = size(bin());
    expect(usual).toBeGreaterThan(1);
    expect(size(bin({ width: 4, depth: 4 }))).toBeGreaterThan(3.5 * usual);
    expect(size(bin({ floorTexture: { pattern: 'diamond', scale: 0 } }))).toBeGreaterThan(usual);
    expect(size(bin({ floorTexture: { pattern: 'ribs' } }))).toBeLessThan(usual);
    const floorPattern = { enabled: true, pattern: 'honeycomb', scale: 0 } as const;
    expect(size(bin({ floorPattern }))).toBeGreaterThan(usual);
  });

  it('leaves out the floor under a scoop', () => {
    const scoop = { ...DEFAULT_BIN_PARAMS.scoop, enabled: true };
    expect(size(bin({ scoop }))).toBeLessThan(0.9 * size(bin()));
  });

  it('counts the whole floor of a custom shape, which builds no scoop', () => {
    const scoop = { ...DEFAULT_BIN_PARAMS.scoop, enabled: true };
    const cellMask: BinParams['cellMask'] = {
      cols: 4,
      rows: 4,
      cells: [0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1],
    };
    expect(size(bin({ cellMask, scoop }))).toBe(size(bin({ cellMask })));
  });
});

describe('the walls in textureStepMb', () => {
  const walls = (over: Partial<BinParams> = {}): BinParams =>
    bin({
      floorTexture: undefined,
      height: 6,
      wallThickness: 2,
      wallTexture: { pattern: 'diamond' },
      ...over,
    });
  const holes = (sides?: BinParams['wallPattern']['sides']): BinParams['wallPattern'] => ({
    ...DEFAULT_BIN_PARAMS.wallPattern,
    enabled: true,
    sides,
  });

  it('adds the walls to the floor', () => {
    const floor = size(bin({ height: 6, wallThickness: 2 }));
    const both = size(walls({ floorTexture: { pattern: 'diamond' } }));
    expect(both).toBeCloseTo(floor + size(walls()), 6);
    expect(size(walls())).toBeGreaterThan(floor);
  });

  it('is nothing when no wall can carry the texture', () => {
    expect(textureStepMb(walls({ wallThickness: 0.8 }))).toBeNull();
  });

  it('counts a wall with holes as smooth, but says that it can have some texture', () => {
    const left = { left: true, right: false, front: false, back: false };
    expect(size(walls({ wallPattern: holes(left) }))).toBeLessThan(size(walls()));
    expect(textureStepMb(walls({ wallPattern: holes() }))).toBe(0);
  });

  it('counts the walls that a hole pattern leaves whole', () => {
    const { slotConfig } = DEFAULT_BIN_PARAMS;
    const slotted: Partial<BinParams> = {
      style: 'slotted',
      slotConfig: {
        ...slotConfig,
        x: { ...slotConfig.x, enabled: true },
        y: { ...slotConfig.y, enabled: false },
      },
    };
    const sides = { left: true, right: true, front: false, back: false };
    expect(size(walls({ ...slotted, wallPattern: holes() }))).toBe(
      size(walls({ ...slotted, wallTexture: { pattern: 'diamond', sides } }))
    );
    const kumiko = { ...holes(), pattern: 'mitsukude' } as const;
    expect(size(walls({ wallThickness: 4, wallPattern: kumiko }))).toBe(
      size(walls({ wallThickness: 4 }))
    );
  });
});

describe('the lid in textureStepMb', () => {
  const lid = (over: Partial<BinParams['lid']> = {}): BinParams['lid'] => ({
    ...DEFAULT_BIN_PARAMS.lid,
    enabled: true,
    stackableTop: false,
    topThicknessMm: 2,
    texture: { pattern: 'diamond' },
    ...over,
  });

  it('adds the lid to the floor', () => {
    const top = size(bin({ floorTexture: undefined, lid: lid() }));
    expect(top).toBeGreaterThan(1);
    expect(size(bin({ lid: lid() }))).toBeCloseTo(size(bin()) + top, 6);
  });

  it('counts only the parts that go into the file', () => {
    const both = bin({ lid: lid() });
    const [all, body, top] = (['all', 'bin', 'lid'] as const).map((p) => textureStepMb(both, p));
    expect(body).toBe(size(bin()));
    expect(top).toBe(size(bin({ floorTexture: undefined, lid: lid() })));
    expect(all).toBeCloseTo((body ?? 0) + (top ?? 0), 6);
    expect(textureStepMb(bin(), 'lid')).toBeNull();
    expect(textureStepMb(bin({ floorTexture: undefined, lid: lid() }), 'bin')).toBeNull();
  });

  it('is nothing for a plate that is too thin', () => {
    const thin = lid({ topThicknessMm: 0.8 });
    expect(textureStepMb(bin({ floorTexture: undefined, lid: thin }))).toBeNull();
  });
});

describe('withoutTexture', () => {
  it('drops each setting, and returns a design that never had one as it is', () => {
    const texture = { pattern: 'ribs' } as const;
    const lid = { ...DEFAULT_BIN_PARAMS.lid, texture };
    const smooth = withoutTexture(bin({ wallTexture: texture, lid }));
    expect('floorTexture' in smooth || 'wallTexture' in smooth || 'texture' in smooth.lid).toBe(
      false
    );
    expect(smooth.lid).toEqual(DEFAULT_BIN_PARAMS.lid);
    expect(withoutTexture(DEFAULT_BIN_PARAMS)).toBe(DEFAULT_BIN_PARAMS);
  });
});
