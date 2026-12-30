import { describe, expect, it } from 'vitest';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import type { BinParams } from '@/shared/types/bin';
import { cutoutInterior } from './binDimensions';
import {
  floorTextureRegions,
  migrateTexture,
  resolveFloorTexture,
  TEXTURE_BORDER_MM,
  TEXTURE_PAD_MM,
  textureShape,
} from './floorTexturePlan';
import { resolveBinFloorMm } from './slotMath';

const bin = (over: Partial<BinParams> = {}): BinParams => ({
  ...DEFAULT_BIN_PARAMS,
  floorTexture: { pattern: 'diamond' },
  ...over,
});

describe('migrateTexture', () => {
  it.each([
    [{ pattern: 'ribs' }, { pattern: 'ribs' }],
    [
      { pattern: 'ribs', scale: 0.3 },
      { pattern: 'ribs', scale: 0.3 },
    ],
    [
      { pattern: 'diamond', scale: 7 },
      { pattern: 'diamond', scale: 1 },
    ],
    [{ pattern: 'diamond', scale: NaN }, { pattern: 'diamond' }],
    [{ pattern: 'diamond', scale: 'big', extra: 1 }, { pattern: 'diamond' }],
    [{ pattern: 'waves' }, undefined],
    [null, undefined],
    ['ribs', undefined],
  ])('reads %j as %j', (raw, expected) => {
    expect(migrateTexture(raw)).toEqual(expected);
  });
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

describe('floorTextureRegions', () => {
  const regions = (over: Partial<BinParams> = {}) => {
    const params = bin({ width: 2, depth: 1, height: 6, ...over });
    const interior = { ...cutoutInterior(params), interiorHeight: 30, collarHeight: 0 };
    return floorTextureRegions(params, interior, resolveBinFloorMm(params));
  };
  const spanX = (outline: readonly (readonly [number, number])[]): readonly [number, number] => {
    const xs = outline.map(([x]) => x);
    return [Math.min(...xs), Math.max(...xs)];
  };

  it('gives each compartment its own region, up to the faces of its walls', () => {
    const { thickness } = DEFAULT_BIN_PARAMS.compartments;
    const compartments = { ...DEFAULT_BIN_PARAMS.compartments, cols: 2, cells: [0, 1] };
    const [left, right] = regions({ compartments });
    expect(spanX(left.outline)[1]).toBeCloseTo(-thickness / 2, 6);
    expect(spanX(right.outline)[0]).toBeCloseTo(thickness / 2, 6);
    expect(TEXTURE_BORDER_MM).toBeGreaterThan(0);
  });

  it('carries the raise of a compartment floor', () => {
    const compartments = {
      ...DEFAULT_BIN_PARAMS.compartments,
      cols: 2,
      cells: [0, 1],
      floorRaises: [6],
    };
    expect(regions({ compartments }).map((r) => r.raiseMm)).toEqual([6, 0]);
  });
});
