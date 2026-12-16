// @vitest-environment node
/** Removable dividers drawn as a layout of their own, measured on the solids. */
import { describe, it, expect, beforeAll } from 'vitest';
import { isValid, measureVolume, unwrap } from 'brepjs';
import { initBrepjs } from './__kernel-tests__/wasmInit';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import type { BinParams } from '@/shared/types/bin';
import {
  calculateDividerPieceHeight,
  dividerGrooveDepth,
  dividerSeatZ,
  getEffectiveSlotDimensions,
} from '@/shared/utils/slotMath';
import { deriveWallSegments } from '@/shared/utils/compartmentGeometry';
import { computeAuthoredDividers } from '@/shared/utils/authoredDividerMath';
import { buildUniqueDividerPieces } from './dividerBuilder';

const INNER_W = 80;
const INNER_D = 80;
const WALL_HEIGHT = 30;

const DIVIDERS: BinParams['dividerPieces'] = {
  height: 'auto',
  thickness: 1.6,
  clearance: 0.25,
  floorGroove: true,
};

function customParams(cols: number, rows: number, cells: number[]): BinParams {
  return {
    ...DEFAULT_BIN_PARAMS,
    style: 'slotted',
    slotConfig: {
      ...DEFAULT_BIN_PARAMS.slotConfig,
      layout: 'custom',
      customGrid: { cols, rows, cells },
    },
    dividerPieces: DIVIDERS,
  };
}

beforeAll(async () => {
  await initBrepjs();
}, 120_000);

describe('removable dividers from a drawn layout', () => {
  it('takes one notch out of each piece where the two cross', () => {
    const { thickness, clearance } = DIVIDERS;
    const { slotWidth, slotDepth } = getEffectiveSlotDimensions(
      DEFAULT_BIN_PARAMS.wallThickness,
      thickness,
      clearance
    );
    const measure = (cols: number, rows: number, cells: number[]) => {
      const params = customParams(cols, rows, cells);
      const specs = computeAuthoredDividers(
        deriveWallSegments({ cols, rows, cells }, INNER_W, INNER_D),
        INNER_W,
        INNER_D,
        thickness,
        slotDepth,
        clearance
      );
      const pieces = buildUniqueDividerPieces(params, INNER_W, INNER_D, WALL_HEIGHT, false);
      expect(pieces).toHaveLength(specs.length);
      const measured = pieces.map(({ shape, label }, i) => ({
        label,
        length: specs[i].length,
        notches: specs[i].notchOffsets.length,
        volume: unwrap(measureVolume(shape)),
      }));
      for (const { shape } of pieces) shape.delete();
      return measured;
    };

    const params = customParams(2, 2, [0, 1, 2, 3]);
    const pieceHeight = calculateDividerPieceHeight(
      DIVIDERS,
      WALL_HEIGHT,
      false,
      dividerSeatZ(params.wallThickness, params.base.style, dividerGrooveDepth(params))
    );
    const notchVolume = slotWidth * (pieceHeight / 2 + clearance) * thickness;

    // The same wall with nothing to cross: what differs is the joint alone.
    const [plain] = measure(2, 1, [0, 1]);
    const crossed = measure(2, 2, [0, 1, 2, 3]);
    expect(crossed.map((piece) => piece.label)).toEqual(['divider-01', 'divider-02']);
    for (const piece of crossed) {
      expect(piece.length).toBeCloseTo(plain.length, 6);
      expect([plain.notches, piece.notches]).toEqual([0, 1]);
      expect(plain.volume - piece.volume, piece.label).toBeCloseTo(notchVolume, 3);
    }
  });

  it('builds a valid piece for each wall of a layout with T-junctions', () => {
    // col0 & col2 full-height; col1 split → a lone horizontal (friction) piece.
    const params = customParams(3, 3, [0, 1, 2, 0, 3, 2, 0, 3, 2]);
    const pieces = buildUniqueDividerPieces(params, 90, 90, WALL_HEIGHT, false);
    expect(pieces).toHaveLength(3);
    for (const { shape, label } of pieces) {
      expect(isValid(shape), label).toBe(true);
      expect(unwrap(measureVolume(shape)), label).toBeGreaterThan(0);
      shape.delete();
    }
  });
});
