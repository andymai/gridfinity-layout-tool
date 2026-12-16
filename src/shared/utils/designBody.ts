import { isSocketlessBase, resolveTileFloorThickness } from '@/shared/types/bin';
import type { BinParams } from '@/shared/types/bin';
import { binDimensions } from './binDimensions';
import { taperWallHeightMm } from './wallDraft';

/** The walled part of a bin's mesh, which an overhang widens. */
export interface DesignBody {
  /** Z (mm, mesh frame) of its underside. */
  readonly baseMm: number;
  /** From the underside to where the stacking lip starts. */
  readonly heightMm: number;
  readonly wallThicknessMm: number;
}

export function designBody(params: BinParams): DesignBody {
  const { base, wallThickness: wallThicknessMm } = params;
  const slab = base.tile === true && !isSocketlessBase(base.style);
  return {
    baseMm: binDimensions(params).floorZ,
    heightMm: slab ? resolveTileFloorThickness(wallThicknessMm) : taperWallHeightMm(params),
    wallThicknessMm,
  };
}
