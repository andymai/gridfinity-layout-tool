import { describe, expect, it } from 'vitest';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants/defaults';
import type { BinParams } from '../types';
import { floorTextureStepMb, withoutTexture } from './stepTexture';

const bin = (over: Partial<BinParams> = {}): BinParams => ({
  ...DEFAULT_BIN_PARAMS,
  width: 2,
  depth: 2,
  floorTexture: { pattern: 'diamond' },
  ...over,
});

describe('floorTextureStepMb', () => {
  it('is 0 for a bin whose floor carries no texture', () => {
    expect(floorTextureStepMb(bin({ floorTexture: undefined }))).toBe(0);
    const base = { ...DEFAULT_BIN_PARAMS.base, solid: true };
    expect(floorTextureStepMb(bin({ base }))).toBe(0);
  });

  it('grows with the floor, with a finer texture, and with drainage holes', () => {
    const size = floorTextureStepMb(bin());
    expect(size).toBeGreaterThan(1);
    expect(floorTextureStepMb(bin({ width: 4, depth: 4 }))).toBeGreaterThan(3.5 * size);
    expect(
      floorTextureStepMb(bin({ floorTexture: { pattern: 'diamond', scale: 0 } }))
    ).toBeGreaterThan(size);
    expect(floorTextureStepMb(bin({ floorTexture: { pattern: 'ribs' } }))).toBeLessThan(size);
    const floorPattern = { enabled: true, pattern: 'honeycomb', scale: 0 } as const;
    expect(floorTextureStepMb(bin({ floorPattern }))).toBeGreaterThan(size);
  });

  it('leaves out the floor under a scoop', () => {
    const scoop = { ...DEFAULT_BIN_PARAMS.scoop, enabled: true };
    expect(floorTextureStepMb(bin({ scoop }))).toBeLessThan(0.9 * floorTextureStepMb(bin()));
  });

  it('counts the whole floor of a custom shape, which builds no scoop', () => {
    const scoop = { ...DEFAULT_BIN_PARAMS.scoop, enabled: true };
    const cellMask: BinParams['cellMask'] = {
      cols: 4,
      rows: 4,
      cells: [0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1],
    };
    expect(floorTextureStepMb(bin({ cellMask, scoop }))).toBe(
      floorTextureStepMb(bin({ cellMask }))
    );
  });
});

describe('withoutTexture', () => {
  it('drops the setting, and returns a design that never had one as it is', () => {
    expect('floorTexture' in withoutTexture(bin())).toBe(false);
    expect(withoutTexture(DEFAULT_BIN_PARAMS)).toBe(DEFAULT_BIN_PARAMS);
  });
});
