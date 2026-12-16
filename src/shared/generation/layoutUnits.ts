import type { Layout } from '@/core/types';
import { heldCutoutFillMm, reanchorCutoutFill } from '@/shared/utils/cutoutFill';
import { withSyncedLidHeight } from '@/shared/utils/lidHeightUnits';
import { withLowProfileBase } from '@/shared/generation/lowProfileBase';
import type { BinParams } from '@/shared/types/bin';
import { withResolvedCutoutDepths } from '@/shared/utils/cutoutDepth';
import { isTurnedPlacement } from '@/shared/utils/placementTurn';
import { withSyncedWallDraft } from '@/shared/utils/wallDraft';

export type LayoutUnits = Pick<
  Layout,
  'gridUnitMm' | 'gridUnitMmY' | 'heightUnitMm' | 'magnetAnchor' | 'lowProfileBase'
>;

/**
 * A design as it prints in a layout. The layout owns the units, so a bin mates
 * with the baseplate whatever the design was saved with, and everything that
 * builds a placed design has to come through here. Returns the same object when
 * nothing changes, which keeps the design's cache keys.
 */
export function withLayoutUnits(params: BinParams, layout: LayoutUnits): BinParams {
  const sameUnits =
    params.gridUnitMm === layout.gridUnitMm &&
    params.gridUnitMmY === layout.gridUnitMmY &&
    params.heightUnitMm === layout.heightUnitMm &&
    params.magnetAnchor === layout.magnetAnchor;
  const withUnits = sameUnits
    ? params
    : withSyncedLidHeight({
        ...params,
        gridUnitMm: layout.gridUnitMm,
        gridUnitMmY: layout.gridUnitMmY,
        heightUnitMm: layout.heightUnitMm,
        magnetAnchor: layout.magnetAnchor,
      });
  const synced = withLowProfileBase(withUnits, layout.lowProfileBase);
  return withSyncedWallDraft(withResolvedCutoutDepths(withHeldCutoutFill(synced, params)));
}

/**
 * The layout's units in the frame of a placed design. One that stands a quarter
 * turn has its width along the layout's depth, so the two pitches swap. Returns
 * the same object when they do not.
 */
export function unitsForPlacement(
  units: LayoutUnits,
  placed: { readonly width: number; readonly depth: number },
  design: { readonly width: number; readonly depth: number }
): LayoutUnits {
  const { gridUnitMm, gridUnitMmY = gridUnitMm } = units;
  if (gridUnitMmY === gridUnitMm || !isTurnedPlacement(placed, design)) return units;
  return { ...units, gridUnitMm: gridUnitMmY, gridUnitMmY: gridUnitMm };
}

export function layoutUnitsKey(units: LayoutUnits): string {
  const {
    gridUnitMm,
    gridUnitMmY = gridUnitMm,
    heightUnitMm,
    magnetAnchor,
    lowProfileBase,
  } = units;
  return `u${gridUnitMm}x${gridUnitMmY}x${heightUnitMm}:${magnetAnchor ?? ''}${lowProfileBase === true ? ':lp' : ''}`;
}

// The height unit and the low-profile base both move the wall height, and a
// fill held to the floor keeps its height across that, as it does across every
// param action (`applyCutoutFillAnchor`).
function withHeldCutoutFill(next: BinParams, prev: BinParams): BinParams {
  if (next === prev) return next;
  const topOffset = reanchorCutoutFill(next, heldCutoutFillMm(prev));
  return topOffset === undefined
    ? next
    : { ...next, cutoutConfig: { ...next.cutoutConfig, topOffset } };
}
