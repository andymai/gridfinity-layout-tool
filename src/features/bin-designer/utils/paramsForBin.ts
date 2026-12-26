import { isFractional, STAGING_ID } from '@/core/constants';
import type { Bin, Layout, OverhangConfig } from '@/core/types';
import { hasDetachableFeet } from '@/features/bin-designer/types/base';
import { withLayoutUnits } from '@/shared/generation/layoutUnits';
import type { BinParams } from '@/shared/types/bin';
import { placedCellMask } from '@/shared/utils/binShape';
import { MASK_CELLS_PER_UNIT } from '@/shared/utils/cellMask';
import type { CellMask } from '@/shared/utils/cellMask';
import { computeMatchedFootLattice } from '@/shared/utils/fractionalEdge';
import { withSyncedLidHeight } from '@/shared/utils/lidHeightUnits';
import { overhangInDesign } from '@/shared/utils/placementTurn';

type HalfCellEdge = 'start' | 'end';

export interface BinSize {
  readonly width: number;
  readonly depth: number;
  readonly height: number;
  /** Where the half cell lands in the drawer, for a side that has one. */
  readonly fractionalEdgeX?: HalfCellEdge;
  readonly fractionalEdgeY?: HalfCellEdge;
}

export interface ParamsForBin {
  readonly params: BinParams;
  /** The bin's custom shape as it stands. The linked bin takes it, with no turn. */
  readonly shape: CellMask | undefined;
}

/** A new design that fits where a layout's bin stands, apart from the overhang of the bin. */
export function paramsForBin(
  size: BinSize,
  source: Bin | undefined,
  layout: Layout,
  defaults: BinParams
): ParamsForBin {
  const { width, depth, height, fractionalEdgeX, fractionalEdgeY } = size;
  // The design takes the shape as the bin stands, so the linked bin covers the
  // same cells with no turn.
  const placed = source === undefined ? undefined : placedCellMask(source);
  const shape =
    placed !== undefined &&
    placed.cols === Math.round(width * MASK_CELLS_PER_UNIT) &&
    placed.rows === Math.round(depth * MASK_CELLS_PER_UNIT)
      ? placed
      : undefined;
  const lattice =
    source === undefined || source.layerId === STAGING_ID
      ? {}
      : computeMatchedFootLattice(
          {
            width,
            depth,
            halfSockets: defaults.base.halfSockets,
            detachableFeet: hasDetachableFeet(defaults.base),
            hasCellMask: shape !== undefined,
          },
          layout.drawer,
          [{ x: source.x, y: source.y }]
        );
  const sized = withSyncedLidHeight({
    ...defaults,
    base: { ...defaults.base, ...lattice },
    ...(shape ? { cellMask: shape } : {}),
    width,
    depth,
    height,
    ...(isFractional(width) && fractionalEdgeX ? { fractionalEdgeX } : {}),
    ...(isFractional(depth) && fractionalEdgeY ? { fractionalEdgeY } : {}),
    // Not manual, so moving the bin later surfaces a mismatch warning.
    fractionalEdgeManualX: false,
    fractionalEdgeManualY: false,
  });
  return { params: withLayoutUnits(sized, layout), shape };
}

/** A placed bin's overhang in the frame of the design that {@link paramsForBin} gives it. */
export const overhangForBin = (
  reach: OverhangConfig,
  source: Bin,
  { params, shape }: ParamsForBin
): OverhangConfig =>
  overhangInDesign(reach, shape ? { ...source, halfTurned: false } : source, params);
