import type { BinParams, BinStyle, CompartmentConfig } from '@/features/bin-designer/types';
import { resolveConstraints } from '@/shared/constraints';
import { carryCompartmentTextsByPosition } from '@/features/bin-designer/utils/compartmentRemap';
import { heldCutoutFillMm, reanchorCutoutFill } from '@/features/bin-designer/utils/cutoutFill';
import { syncedLidHeight } from '@/features/bin-designer/utils/lidHeightUnits';
import { withResolvedCutoutDepths } from '@/shared/utils/cutoutDepth';
import { resolveSlant } from '@/shared/utils/slantPlan';
import { withSyncedWallDraft } from '@/shared/utils/wallDraft';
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

/** The lid's extra height that follows the bin's height units, as every store write syncs it. */
export function withSyncedLidHeight(params: BinParams): BinParams {
  const synced = syncedLidHeight(params);
  if (!synced || params.lid.extraHeightMm === synced.extraHeightMm) return params;
  return { ...params, lid: { ...params.lid, extraHeightMm: synced.extraHeightMm } };
}

/** A slanted bin has no stacking lip; every store write drops it. */
export function withoutSlantLip(params: BinParams): BinParams {
  if (!params.base.stackingLip || resolveSlant(params) === null) return params;
  return { ...params, base: { ...params.base, stackingLip: false } };
}

/** What every store write derives from the params, in the store's order. */
export function withStoreSyncs(params: BinParams): BinParams {
  return withResolvedCutoutDepths(
    withSyncedWallDraft(withoutSlantLip(withSyncedLidHeight(params)))
  );
}

/**
 * A fresh uniform grid of `cols × rows`, as the grid buttons make it. Labels
 * carry by position where they fit; the metadata of the old grid's cells,
 * dividers, plates and colors drops, since it names cells the grid lost.
 */
export function regridCompartments(
  compartments: CompartmentConfig,
  cols: number,
  rows: number
): { readonly compartments: CompartmentConfig; readonly droppedCount: number } {
  const carried = carryCompartmentTextsByPosition(compartments, cols, rows);
  const {
    compartmentTexts: _t,
    labelPlateWidths: _w,
    labelIcons: _i,
    dividerOverrides: _o,
    compartmentColors: _c,
    compartmentColorScopes: _cs,
    ...keep
  } = compartments;
  const hasCarried = carried.texts.some((text) => text.length > 0);
  return {
    compartments: {
      ...keep,
      cols,
      rows,
      cells: Array.from({ length: rows * cols }, (_, i) => i),
      ...(hasCarried ? { compartmentTexts: carried.texts } : {}),
    },
    droppedCount: carried.droppedCount,
  };
}

/**
 * The params that `setParams(partial)` writes: the partial merged in, a custom
 * shape kept aligned to the footprint, and an anchored cutout fill held at its
 * height. A proposal that shows these params, with `withStoreSyncs`, is the
 * design that Apply stores.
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

// A Map, so a crafted style such as `constructor` finds no inherited feature.
const STYLE_FEATURE: ReadonlyMap<string, 'style.slotted' | 'style.solid'> = new Map([
  ['slotted', 'style.slotted'],
  ['solid', 'style.solid'],
]);

/**
 * The design after a switch of interior style, as the style picker makes it:
 * the constraint engine sets `base.solid` with the solid style and turns off
 * the features that the new style rules out.
 */
export function paramsWithStyle(params: BinParams, style: BinStyle): BinParams {
  if (style === params.style) return params;
  const enable = STYLE_FEATURE.get(style);
  if (enable) return resolveConstraints(params, { feature: enable, enabled: true }).params;
  const disable = STYLE_FEATURE.get(params.style);
  if (disable) return resolveConstraints(params, { feature: disable, enabled: false }).params;
  return { ...params, style };
}
