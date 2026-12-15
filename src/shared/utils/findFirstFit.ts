import { gridUnits } from '@/core/types';
import type { BinCellMask, DesignId, GridUnits, HeightUnits, LayerId, Layout } from '@/core/types';
import { canHalfTurn } from './placementTurn';
import { canPlaceBin } from './validation';

export interface FitRect {
  x: GridUnits;
  y: GridUnits;
  width: GridUnits;
  depth: GridUnits;
  /** Set where only the half-turned shape fits there. */
  halfTurned?: boolean;
}

export interface FirstFitOptions {
  /** Position step in grid units: 1, or 0.5 on a half grid. */
  readonly step?: number;
  readonly linkedDesignId?: DesignId;
  /** The bin's custom shape, which other bins' empty cells can take. */
  readonly cellMask?: BinCellMask;
  /** A cheap check that runs before `canPlaceBin`, to skip hopeless positions. */
  readonly prefilter?: (rect: FitRect) => boolean;
  /** A further check on a position that `canPlaceBin` accepts. */
  readonly accept?: (rect: FitRect) => boolean;
  readonly turn?: boolean;
  /** With `turn` false, search the shape at this half turn in place of the shape as authored. */
  readonly halfTurned?: boolean;
}

/**
 * First free position on `layerId`, scanning rows from the front-left, trying
 * the as-authored orientation and then, unless `turn` is false, width/depth
 * swapped (canPlaceBin never rotates). A shaped bin that can half turn also
 * tries both again half-turned, so its shape can take each of its four turns.
 */
export function findFirstFit(
  layout: Layout,
  layerId: LayerId,
  width: number,
  depth: number,
  height: HeightUnits,
  {
    step = 1,
    linkedDesignId,
    cellMask,
    prefilter,
    accept,
    turn = true,
    halfTurned = false,
  }: FirstFitOptions = {}
): FitRect | null {
  const sizes =
    width === depth || !turn
      ? [{ width, depth }]
      : [
          { width, depth },
          { width: depth, depth: width },
        ];
  const halves = !turn
    ? [halfTurned]
    : cellMask !== undefined &&
        canHalfTurn({
          linkedDesignId,
          pairId: undefined,
          width: gridUnits(width),
          depth: gridUnits(depth),
          cellMask,
        })
      ? [false, true]
      : [false];
  const orientations = halves.flatMap((halfTurned) =>
    sizes.map((size) => ({ ...size, halfTurned }))
  );
  for (const orientation of orientations) {
    for (let y = 0; y <= layout.drawer.depth - orientation.depth; y += step) {
      for (let x = 0; x <= layout.drawer.width - orientation.width; x += step) {
        const rect: FitRect = {
          x: gridUnits(x),
          y: gridUnits(y),
          width: gridUnits(orientation.width),
          depth: gridUnits(orientation.depth),
          ...(orientation.halfTurned ? { halfTurned: true } : {}),
        };
        if (
          (prefilter === undefined || prefilter(rect)) &&
          canPlaceBin({ ...rect, height, linkedDesignId, cellMask }, layerId, layout).valid &&
          (accept === undefined || accept(rect))
        ) {
          return rect;
        }
      }
    }
  }
  return null;
}
