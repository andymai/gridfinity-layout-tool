import { describe, expect, it } from 'vitest';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import type { BinParams } from '@/shared/types/bin';
import { resolveFloorTexture, TEXTURE_PAD_MM, textureShape } from './textureShape';

const bin = (over: Partial<BinParams> = {}): BinParams => ({
  ...DEFAULT_BIN_PARAMS,
  floorTexture: { pattern: 'diamond' },
  ...over,
});

describe('textureShape', () => {
  it('grows from fine to bold in whole layers', () => {
    const shapes = [0, 0.25, 0.5, 0.75, 1].map((scale) =>
      textureShape({ pattern: 'diamond', scale })
    );
    expect(shapes[0].sizeMm).toBe(2);
    expect(shapes[4].sizeMm).toBe(4);
    for (const { heightMm } of shapes) {
      expect((heightMm - TEXTURE_PAD_MM) / 0.2).toBeCloseTo(
        Math.round((heightMm - TEXTURE_PAD_MM) / 0.2),
        6
      );
    }
    expect(shapes.map((s) => s.heightMm)).toEqual(
      [...shapes.map((s) => s.heightMm)].sort((a, b) => a - b)
    );
    expect(textureShape({ pattern: 'ribs' })).toEqual(
      textureShape({ pattern: 'ribs', scale: 0.5 })
    );
  });
});

describe('resolveFloorTexture', () => {
  it('needs a closed floor, and keeps the setting of a bin without one', () => {
    expect(resolveFloorTexture(bin())).toEqual({ pattern: 'diamond' });
    expect(resolveFloorTexture(bin({ floorTexture: undefined }))).toBeNull();
    const { base } = DEFAULT_BIN_PARAMS;
    expect(resolveFloorTexture(bin({ base: { ...base, solid: true } }))).toBeNull();
    expect(resolveFloorTexture(bin({ base: { ...base, spacer: true } }))).toBeNull();
    expect(resolveFloorTexture(bin({ base: { ...base, lightweight: true } }))).toBeNull();
    expect(resolveFloorTexture(bin({ style: 'slotted' }))).toBeNull();
  });
});
