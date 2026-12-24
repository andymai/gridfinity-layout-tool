import type { BinParams, Cutout } from '@/shared/types/bin';
import type { CellMask } from '@/shared/utils/cellMask';
import type { MeshData } from '@/features/generation/bridge/types';
import { deriveDimensions } from '../pipeline/context';
import { columnCrossings } from './meshAssertions';
import { makeCutout } from './scenarioTypes';

export function peg(overrides: Partial<Cutout>): Cutout {
  return makeCutout({
    id: 'peg',
    shape: 'circle',
    width: 10,
    depth: 10,
    cutDepth: 20,
    ...overrides,
  });
}

/** Highest surface over a point given in mm from the interior's front-left corner. */
export function topAt(mesh: MeshData, params: BinParams, ix: number, iy: number): number {
  const dim = deriveDimensions(params, false);
  const x = dim.innerOffsetX - dim.innerW / 2 + ix;
  const y = dim.innerOffsetY - dim.innerD / 2 + iy;
  return Math.max(...columnCrossings(mesh, x, y));
}

export function floorTop(params: BinParams): number {
  const dim = deriveDimensions(params, false);
  return dim.baseOffsetZ + dim.floorThickness;
}

/** 3×3 with the front-right grid cell missing, at half-cell resolution. */
export const L_MASK: CellMask = {
  cols: 6,
  rows: 6,
  cells: [
    [1, 1, 1, 1, 0, 0],
    [1, 1, 1, 1, 0, 0],
    [1, 1, 1, 1, 1, 1],
    [1, 1, 1, 1, 1, 1],
    [1, 1, 1, 1, 1, 1],
    [1, 1, 1, 1, 1, 1],
  ].flat() as (0 | 1)[],
};
