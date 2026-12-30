import { describe, expect, it } from 'vitest';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import type { BinParams } from '@/shared/types/bin';
import { createInitialContext } from '@/features/generation/worker/generators/pipeline/context';
import { cutoutInterior } from './binDimensions';
import {
  floorTextureRegions,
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

describe('a texture and an imported pocket', () => {
  it('never share a bin, because a pocket is cut only into a solid one', () => {
    const styles = [
      'standard',
      'magnet',
      'screw',
      'magnet_and_screw',
      'weighted',
      'flat',
      'lid',
    ] as const;
    const flags = [false, true];
    let textured = 0;
    for (const style of styles) {
      for (const solid of flags) {
        for (const tile of flags) {
          for (const shell of ['standard', 'solid', 'slotted'] as const) {
            const params = bin({
              style: shell,
              base: { ...DEFAULT_BIN_PARAMS.base, style, solid, tile },
            });
            if (resolveFloorTexture(params) === null) continue;
            textured += 1;
            expect(createInitialContext(params).dimensions.solid, `${style} ${shell}`).toBe(false);
          }
        }
      }
    }
    expect(textured).toBeGreaterThan(0);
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

  it('stands on the raised floor of an undivided bin, which a custom shape never builds', () => {
    const one = { ...DEFAULT_BIN_PARAMS.compartments, floorRaises: [6] };
    const [whole] = regions();
    expect(regions({ compartments: one })).toEqual([{ ...whole, raiseMm: 6 }]);

    const cellMask: BinParams['cellMask'] = { cols: 4, rows: 2, cells: [0, 1, 1, 1, 1, 1, 1, 1] };
    expect(regions({ compartments: one, cellMask })).toEqual([whole]);
    const halves = { ...one, cols: 2, cells: [0, 1] };
    expect(regions({ compartments: halves, cellMask })).toEqual([whole]);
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
