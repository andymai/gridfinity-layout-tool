import { LID_CORNER_RADIUS } from '@/features/bin-designer/types';
import type { BinParams } from '@/features/bin-designer/types';
import { isNestingBase } from '@/shared/types/bin';
import { isPartialMask } from '@/shared/utils/cellMask';
import { collarHeightMm } from '@/shared/utils/labelTabPlan';
import { GRIDFINITY } from '@/shared/constants/bin';
import { builtFloorRaises } from '@/shared/utils/insideWallFloor';
import { computeInteriorHeight } from '@/shared/utils/scoopCalculations';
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

/** How far the lowest compartment is raised, of all and along each wall. */
function floorRaisesMm(
  params: BinParams
): Record<'lowest' | 'left' | 'right' | 'front' | 'back', number> {
  const { wallHeight } = binDimensions(params);
  const raises = builtFloorRaises(
    params,
    resolveBinFloorMm(params),
    computeInteriorHeight(wallHeight, params.base.stackingLip, GRIDFINITY.LIP_SMALL_TAPER)
  );
  const { cols, rows, cells } = params.compartments;
  const along = (at: (col: number, row: number) => boolean): number =>
    Math.min(
      ...cells.flatMap((id, i) => (at(i % cols, Math.floor(i / cols)) ? [raises.get(id) ?? 0] : []))
    );
  return {
    lowest: along(() => true),
    left: along((col) => col === 0),
    right: along((col) => col === cols - 1),
    front: along((_col, row) => row === 0),
    back: along((_col, row) => row === rows - 1),
  };
}

/** Floor top to wall top. Zero or less where the floor fills the wall. */
export function cavityHeightMm(params: BinParams): number {
  return bodyHeightMm(params) - floorTopMm(params);
}

/**
 * The cavity at its floor, where a tapered wall stands furthest in: at each
 * wall, the lowest of the compartments along it. A Nesting body's mouth cuts
 * through the body's own floor, so its cavity starts there too.
 */
function cavityAtFloor(params: BinParams): { innerW: number; innerD: number } {
  const { innerW, innerD } = cutoutInterior(params);
  const { taper } = resolveOverhang(params.overhang);
  if (!taper) return { innerW, innerD };
  const floorMm = resolveBinFloorMm(params);
  const raises = floorRaisesMm(params);
  const inset = (side: 'left' | 'right' | 'front' | 'back'): number =>
    builtTaperInsetAt(
      taper,
      taper[side],
      floorMm + raises[side],
      bodyHeightMm(params),
      params.wallThickness
    );
  return {
    innerW: innerW - inset('left') - inset('right'),
    innerD: innerD - inset('front') - inset('back'),
  };
}

/**
 * Clear size of the empty cavity: floor top to wall top, wall to wall.
 *
 * Width and depth are the narrowest the cavity gets, so a tapered wall counts
 * where it meets the floor. Where compartments are raised, the lowest one is the
 * floor. Height stops at the wall top; the stacking lip rises above it. Mirrors `deriveDimensions` (`wallTopZ` less the floor top);
 * `interiorDimensions.test.ts` holds the two together.
 *
 * Null when there is no single closed cavity to measure: a solid block, a
 * base-only plate, an open lightweight floor, or a non-rectangular footprint.
 */
export function binInteriorDimensions(params: BinParams): InteriorDimensions | null {
  if (params.base.solid || isLiteFloorOpen(params) || isPartialMask(params.cellMask)) return null;

  if (binDimensions(params).wallHeight <= 0) return null;

  const { innerW, innerD } = cavityAtFloor(params);
  const heightMm = cavityHeightMm(params) - floorRaisesMm(params).lowest;
  const mouth = isNestingBase(params.base) ? nestingMouth(params) : null;
  const widthMm = Math.min(innerW, mouth?.widthMm ?? innerW);
  const depthMm = Math.min(innerD, mouth?.depthMm ?? innerD);
  if (widthMm <= 0 || depthMm <= 0 || heightMm <= 0) return null;

  return { widthMm, depthMm, heightMm };
}
