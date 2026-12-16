import { LID_CORNER_RADIUS } from '@/features/bin-designer/types';
import type { BinParams } from '@/features/bin-designer/types';
import { isNestingBase } from '@/shared/types/bin';
import { isPartialMask } from '@/shared/utils/cellMask';
import { collarHeightMm } from '@/shared/utils/labelTabPlan';
import { isLiteFloorOpen, resolveBinFloorMm } from '@/shared/utils/slotMath';
import {
  binDimensions,
  cutoutInterior,
  expandInteriorForOverhang,
} from '@/shared/utils/binDimensions';
import { builtTaperInsetAt, resolveOverhang } from '@/shared/utils/overhang';

export interface InteriorDimensions {
  readonly widthMm: number;
  readonly depthMm: number;
  readonly heightMm: number;
}

/**
 * Width and depth of the opening a Nesting body cuts down to its bed-level
 * floor. It sits `LID_CORNER_RADIUS` in from the footprint, inside the cavity
 * the wall encloses above it, so it is the narrowest part.
 */
function nestingMouth(params: BinParams): { widthMm: number; depthMm: number } {
  const { innerW, innerD } = expandInteriorForOverhang(
    params.width * params.gridUnitMm - 2 * LID_CORNER_RADIUS,
    params.depth * (params.gridUnitMmY ?? params.gridUnitMm) - 2 * LID_CORNER_RADIUS,
    params.overhang,
    params.cellMask
  );
  return { widthMm: innerW, depthMm: innerD };
}

/** Z of the floor's top above the body's underside. */
function floorTopMm(params: BinParams): number {
  const floorMm = resolveBinFloorMm(params);
  // A Nesting body drops its floor onto the bed, under the skirt every other
  // lid-mating base seats its floor on.
  return isNestingBase(params.base) ? floorMm - binDimensions(params).floorZ : floorMm;
}

function bodyHeightMm(params: BinParams): number {
  return binDimensions(params).wallHeight + collarHeightMm(params);
}

/** Floor top to wall top. Zero or less where the floor fills the wall. */
export function cavityHeightMm(params: BinParams): number {
  return bodyHeightMm(params) - floorTopMm(params);
}

/**
 * The cavity at its floor, where a tapered wall stands furthest in. A Nesting
 * body's mouth cuts through the body's own floor, so its cavity starts there too.
 */
function cavityAtFloor(params: BinParams): { innerW: number; innerD: number } {
  const { innerW, innerD } = cutoutInterior(params);
  const { taper } = resolveOverhang(params.overhang);
  if (!taper) return { innerW, innerD };
  const z = resolveBinFloorMm(params);
  const inset = (side: number): number =>
    builtTaperInsetAt(taper, side, z, bodyHeightMm(params), params.wallThickness);
  return {
    innerW: innerW - inset(taper.left) - inset(taper.right),
    innerD: innerD - inset(taper.front) - inset(taper.back),
  };
}

/**
 * Clear size of the empty cavity: floor top to wall top, wall to wall.
 *
 * Width and depth are the narrowest the cavity gets, so a tapered wall counts
 * where it meets the floor. Height stops at the wall top; the stacking lip
 * rises above it. Mirrors `deriveDimensions` (`wallTopZ` less the floor top);
 * `interiorDimensions.test.ts` holds the two together.
 *
 * Null when there is no single closed cavity to measure: a solid block, a
 * base-only plate, an open lightweight floor, or a non-rectangular footprint.
 */
export function binInteriorDimensions(params: BinParams): InteriorDimensions | null {
  if (params.base.solid || isLiteFloorOpen(params) || isPartialMask(params.cellMask)) return null;

  if (binDimensions(params).wallHeight <= 0) return null;

  const { innerW, innerD } = cavityAtFloor(params);
  const heightMm = cavityHeightMm(params);
  const mouth = isNestingBase(params.base) ? nestingMouth(params) : null;
  const widthMm = Math.min(innerW, mouth?.widthMm ?? innerW);
  const depthMm = Math.min(innerD, mouth?.depthMm ?? innerD);
  if (widthMm <= 0 || depthMm <= 0 || heightMm <= 0) return null;

  return { widthMm, depthMm, heightMm };
}
