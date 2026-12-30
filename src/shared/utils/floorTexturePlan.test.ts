import { describe, expect, it } from 'vitest';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import type { BinParams } from '@/shared/types/bin';
import { createInitialContext } from '@/features/generation/worker/generators/pipeline/context';
import { cutoutInterior } from './binDimensions';
import { floorTextureRegions, TEXTURE_BORDER_MM } from './floorTexturePlan';
import { resolveFloorTexture } from './textureShape';
import { resolveBinFloorMm } from './slotMath';

const bin = (over: Partial<BinParams> = {}): BinParams => ({
  ...DEFAULT_BIN_PARAMS,
  floorTexture: { pattern: 'diamond' },
  ...over,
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
