/**
 * The solid fill level of a cutout bin, in both directions.
 *
 * `cutoutConfig.topOffset` is the only value stored. {@link solidFillOffsetMm}
 * turns it into the plane that gets built, and every consumer of that plane
 * reads it there: the generator's `solidSurfaceZ`, the shape cache key, the
 * print estimate and the knife-depth clamp. So the "from the floor" the
 * user asked for (#3697) is a VIEW of that number plus a rule about what to
 * hold fixed when the bin resizes, never a second stored geometry value that
 * could disagree with it.
 *
 * The rule is `fillReference`. Against the rim, `topOffset` is what stays put
 * and the fill grows with the bin. Against the floor, the fill height stays put
 * and `topOffset` absorbs the change, which is what makes a CR2025 pocket depth
 * survive a bump from 3 to 4 height units.
 */

import { baseWallHeight, GRIDFINITY_SPEC } from '@/shared/printSettings/gridfinityGeometry';
import { plateThicknessMm } from '@/shared/types/bin';
import type { BinParams } from '@/shared/types/bin';
import { collarHeightMm } from '@/shared/utils/binDimensions';

/**
 * Thinnest fill the generator can be asked for.
 *
 * `buildCutoutCuts` drops every cutout once `solidSurfaceZ <= 0`, so the slider
 * has to stop short of the wall height rather than reach it. Half a millimetre
 * is the step the control already used.
 */
export const MIN_CUTOUT_FILL_MM = 0.5;

export const CUTOUT_FILL_STEP_MM = 0.5;

/** Interior wall height (mm) the fill level is measured within. */
export function cutoutWallHeightMm(
  params: Pick<BinParams, 'base' | 'height' | 'heightUnitMm'>
): number {
  return baseWallHeight(params.base, params.height * params.heightUnitMm);
}

export type SolidFillParams = Pick<
  BinParams,
  'base' | 'height' | 'heightUnitMm' | 'wallThickness' | 'extraWallHeightMm'
> & { readonly cutoutConfig: Pick<BinParams['cutoutConfig'], 'topOffset'> };

/**
 * The least that a fill ends below the wall top. The feet of a stacked bin reach
 * past the lip into the top of the walls, so a fill level with them would carry
 * the bin in place of the lip. Extra wall height gives the same room.
 */
export function fillSeatMm(params: Omit<SolidFillParams, 'cutoutConfig'>): number {
  if (!params.base.stackingLip) return 0;
  const aboveFloor = cutoutWallHeightMm(params) - plateThicknessMm(params.wallThickness);
  return Math.max(
    0,
    Math.min(GRIDFINITY_SPEC.LIP_SMALL_TAPER - collarHeightMm(params), aboveFloor)
  );
}

/** How far below the wall top the solid fill is built. */
export function solidFillOffsetMm(params: SolidFillParams): number {
  return Math.max(params.cutoutConfig.topOffset, fillSeatMm(params));
}

/** Largest offset that still leaves a fill for cutouts to cut into. */
export function maxCutoutTopOffsetMm(wallHeightMm: number): number {
  return Math.max(0, wallHeightMm - MIN_CUTOUT_FILL_MM);
}

/** Height (mm) of the solid fill above the interior floor. */
export function cutoutFillHeightMm(wallHeightMm: number, topOffsetMm: number): number {
  return clampFillHeight(wallHeightMm, wallHeightMm - topOffsetMm);
}

/** The offset that puts the fill surface at `fillHeightMm` above the floor. */
export function topOffsetForFillHeight(wallHeightMm: number, fillHeightMm: number): number {
  return wallHeightMm - clampFillHeight(wallHeightMm, fillHeightMm);
}

function clampFillHeight(wallHeightMm: number, fillHeightMm: number): number {
  if (!Number.isFinite(fillHeightMm)) return wallHeightMm;
  return Math.min(wallHeightMm, Math.max(MIN_CUTOUT_FILL_MM, fillHeightMm));
}

/**
 * Fill height (mm) to hold across a param change, or null when nothing is held.
 *
 * Captured as a NUMBER before the change, never as a reference into the params:
 * `updateBase` mutates `params.base` in place, so a snapshot holding that
 * object would read the new style back and conclude nothing moved.
 */
export function heldCutoutFillMm(params: BinParams): number | null {
  if (params.cutoutConfig.fillReference !== 'floor') return null;
  return cutoutFillHeightMm(cutoutWallHeightMm(params), solidFillOffsetMm(params));
}

/**
 * The `topOffset` that restores `heldMm` at the new wall height, or `undefined`
 * to leave it alone.
 *
 * Takes the held height rather than the previous params so it cannot be fooled
 * by an in-place mutation, and so a rim-anchored design (the default) costs one
 * property read instead of a snapshot of the whole param tree.
 *
 * A fill that the seat holds down already is left as stored, so that it rises
 * again when the lip goes.
 */
export function reanchorCutoutFill(next: BinParams, heldMm: number | null): number | undefined {
  if (heldMm === null) return undefined;
  const wallHeight = cutoutWallHeightMm(next);
  const built = solidFillOffsetMm(next);
  if (
    built > next.cutoutConfig.topOffset &&
    Math.abs(cutoutFillHeightMm(wallHeight, built) - heldMm) < 1e-9
  ) {
    return undefined;
  }
  const topOffset = topOffsetForFillHeight(wallHeight, heldMm);
  return topOffset === next.cutoutConfig.topOffset ? undefined : topOffset;
}
