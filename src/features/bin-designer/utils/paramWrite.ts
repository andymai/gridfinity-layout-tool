import type { BinParams } from '@/features/bin-designer/types';
import { heldCutoutFillMm, reanchorCutoutFill } from '@/features/bin-designer/utils/cutoutFill';
import {
  MASK_CELLS_PER_UNIT,
  type CellMask,
  isAllFilled,
  resizeMask,
  validateMask,
} from '@/shared/utils/cellMask';

/**
 * Resize a cellMask to match new `width × depth` (in grid units). If the
 * resized mask turns out to be structurally invalid (very rare — the caller
 * changed dimensions in a way that disconnects the shape) or if it now
 * covers the full footprint, return `undefined` so the generator drops back
 * to the rectangle fast-path.
 */
export function reshapeOrClearMask(
  mask: CellMask,
  widthUnits: number,
  depthUnits: number
): CellMask | undefined {
  const cols = Math.round(widthUnits * MASK_CELLS_PER_UNIT);
  const rows = Math.round(depthUnits * MASK_CELLS_PER_UNIT);
  if (mask.cols === cols && mask.rows === rows) return mask;
  const resized = resizeMask(mask, cols, rows);
  if (isAllFilled(resized)) return undefined;
  if (validateMask(resized) !== null) return undefined;
  return resized;
}

/**
 * The params that `setParams(partial)` writes: the partial merged in, a custom
 * shape kept aligned to the footprint, and an anchored cutout fill held at its
 * height. A proposal that shows these params is the design that Apply stores.
 */
export function paramsAfterSet(params: BinParams, partial: Partial<BinParams>): BinParams {
  const heldFill = heldCutoutFillMm(params);
  const merged: BinParams = { ...params, ...partial };
  const next: BinParams = merged.cellMask
    ? { ...merged, cellMask: reshapeOrClearMask(merged.cellMask, merged.width, merged.depth) }
    : merged;
  const topOffset = reanchorCutoutFill(next, heldFill);
  return topOffset === undefined
    ? next
    : { ...next, cutoutConfig: { ...next.cutoutConfig, topOffset } };
}
