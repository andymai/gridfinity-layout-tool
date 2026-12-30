/**
 * The cavity of each compartment in plan, and whether the worker can cut them
 * from the body. A grid that it cannot cut gets divider walls instead, under
 * the stricter cell rule of `dividersFit`.
 */

import type { BinParams } from '@/shared/types/bin';
import { GRIDFINITY_SPEC } from '@/shared/printSettings/gridfinityGeometry';
import { binDimensions, collarHeightMm, cutoutInterior } from './binDimensions';
import { isPartialMask } from './cellMask';
import { cavityOutline, cavitySpan, fourSidedCavities, hasExteriorCorner } from './cavityCorners';
import type { CavityCorners } from './cavityCorners';
import { dividersFit, getCompartmentBounds } from './compartmentGrid';
import type { InteriorSize } from './compartmentGrid';
import { boundsOf, subtractRegion } from './convexRegion';
import type { ConvexRegion, RegionBounds } from './convexRegion';
import { hasDividerLean } from './dividerOverrides';
import { dividerFootprints } from './dividerRuns';
import { clamp } from './math';
import { computeInteriorHeight } from './scoopCalculations';
import { isSlottedBody } from './slotFreeWalls';
import { lowFrontTabRoom } from './lowFrontPlan';
import type { LabelTabRoom } from './lowFrontPlan';
import {
  compartmentDividerCeiling,
  resolveCompartmentDividerHeight,
} from '@/shared/utils/slotMath';

const { BOX_CORNER_RADIUS, LIP_SMALL_TAPER } = GRIDFINITY_SPEC;

/**
 * Whether the bin's compartments produce internal divider walls (>1 distinct
 * compartment ID). Single-compartment bins (`cells: [0]` or all identical)
 * don't need walls — the inner cavity is a single region.
 */
export function hasMultipleCompartments(params: BinParams): boolean {
  const { cells } = params.compartments;
  if (cells.length === 0) return false;
  return new Set(cells).size > 1;
}

/**
 * Tight precondition check for the multi-cavity-cut shell path. Verifies
 * that every per-compartment cavity rectangle would have positive width and
 * depth after inset by `thickness/2` on shared boundaries. If any cavity
 * would collapse, the upstream cut would fail in OCCT — better to fall
 * through to the additive-fuse path now than crash buildBinBox later.
 */
function cavitiesAreViable(params: BinParams, innerW: number, innerD: number): boolean {
  if (innerW <= 0 || innerD <= 0) return false;
  const { cols, rows, thickness, cells } = params.compartments;
  if (cols < 1 || rows < 1 || cells.length !== cols * rows) return false;
  const cellW = innerW / cols;
  const cellD = innerD / rows;
  const half = thickness / 2;
  // Minimum viable cavity dimension: 2× wall thickness so each compartment
  // still has usable interior after the inset (same heuristic the additive
  // path uses in `buildCompartmentWallsInScope`).
  const minDim = thickness * 2;
  const compIds = new Set(cells);
  for (const id of compIds) {
    const bounds = getCompartmentBounds(params.compartments, id);
    if (!bounds) return false;
    const { minCol, maxCol, minRow, maxRow } = bounds;
    const compW =
      (maxCol - minCol + 1) * cellW - (minCol > 0 ? half : 0) - (maxCol < cols - 1 ? half : 0);
    const compD =
      (maxRow - minRow + 1) * cellD - (minRow > 0 ? half : 0) - (maxRow < rows - 1 ? half : 0);
    if (compW < minDim || compD < minDim) return false;
  }
  return true;
}

/**
 * Whether every bin-perimeter cavity corner can be rounded with the full
 * inner-shell radius (`BOX_CORNER_RADIUS − wallThickness`). On thin walls a
 * corner compartment narrower than twice that radius can only be partially
 * rounded, so its sharp residue still pokes past the outer arc and reopens
 * the corner gap — such bins must fall back to the additive-fuse path
 * (whose rounded hollow shell has no corner gap). Thick-walled bins are
 * always safe: a sharp cavity corner never reaches past the arc, so cell
 * size is irrelevant.
 */
function cornersRoundCleanly(
  params: BinParams,
  cavities: ReadonlyMap<number, CavityCorners>
): boolean {
  const targetR = BOX_CORNER_RADIUS - params.wallThickness;
  // Sharp corners only over-cut below BOX_CORNER_RADIUS·(1 − 1/√2); above
  // that threshold there is no gap to fix regardless of compartment size.
  if (targetR <= BOX_CORNER_RADIUS / Math.SQRT2) return true;
  const need = 2 * targetR;
  for (const corners of cavities.values()) {
    if (!hasExteriorCorner(corners.exterior)) continue;
    const { cavW, cavD } = cavitySpan(corners);
    if (cavW < need || cavD < need) return false;
  }
  return true;
}

/** The interior that the compartments divide, in mm. */
export interface CompartmentInterior extends InteriorSize {
  readonly interiorHeight: number;
  /** How far the walls rise above the interior's top. */
  readonly collarHeight: number;
}

export function compartmentInterior(params: BinParams): CompartmentInterior {
  const { innerW, innerD } = cutoutInterior(params);
  return {
    innerW,
    innerD,
    interiorHeight: computeInteriorHeight(
      binDimensions(params).wallHeight,
      params.base.stackingLip,
      LIP_SMALL_TAPER
    ),
    collarHeight: collarHeightMm(params),
  };
}

/** An interior with the openings that the worker cuts between its dividers. */
export interface DividedInterior extends InteriorSize {
  /** One cavity per compartment. Null where the dividers are walls of their own, or missing. */
  readonly cavities: ReadonlyMap<number, CavityCorners> | null;
  /** Set when a low front lowers part of the walls that label tabs hang from. */
  readonly tabRoom?: LabelTabRoom;
}

export function dividedInterior(
  params: BinParams,
  interior: Partial<CompartmentInterior> = {}
): DividedInterior {
  const resolved = { ...compartmentInterior(params), ...interior };
  const { innerW, innerD } = resolved;
  const tabRoom = lowFrontTabRoom(params);
  return {
    innerW,
    innerD,
    cavities: cutCavities(params, resolved),
    ...(tabRoom ? { tabRoom } : {}),
  };
}

/**
 * Whether the worker cuts one cavity per compartment from a solid body, which
 * leaves the dividers standing. It avoids the fuse T-junction at the cavity
 * floor that BambuStudio flags as non-manifold, so every grid takes it whose
 * dividers are upright, full-height residue between rectangles.
 */
export function compartmentsBakeIntoShell(
  params: BinParams,
  interior: CompartmentInterior
): boolean {
  return cutCavities(params, interior) !== null;
}

export function dividersRiseIntoLip(
  params: BinParams,
  { innerW, innerD }: InteriorSize = cutoutInterior(params)
): boolean {
  return params.base.stackingLip && dividersFit(params.compartments, innerW, innerD);
}

function cutCavities(
  params: BinParams,
  { innerW, innerD, interiorHeight, collarHeight }: CompartmentInterior
): DividedInterior['cavities'] {
  // A cut pocket reaches the rim: it can express neither a divider that stops
  // below the interior's top nor one that stops below a collar.
  const { dividerHeight } = params.compartments;
  const ceiling = compartmentDividerCeiling(
    interiorHeight,
    dividersRiseIntoLip(params, { innerW, innerD })
  );
  const dividersReachTop =
    collarHeight === 0 && (typeof dividerHeight !== 'number' || dividerHeight >= ceiling);
  if (
    !dividersReachTop ||
    isSlottedBody(params) ||
    isPartialMask(params.cellMask) ||
    hasDividerLean(params.compartments) ||
    !hasMultipleCompartments(params) ||
    !cavitiesAreViable(params, innerW, innerD)
  ) {
    return null;
  }
  const cavities = fourSidedCavities(params.compartments, innerW, innerD);
  return cavities && cornersRoundCleanly(params, cavities) ? cavities : null;
}

/** Whether a hollow bin with this interior gets the dividers of its grid, either way. */
export function compartmentsCanBeBuilt(params: BinParams, interior: CompartmentInterior): boolean {
  return (
    compartmentsBakeIntoShell(params, interior) ||
    dividersFit(params.compartments, interior.innerW, interior.innerD)
  );
}

/**
 * How a hollow bin gets its dividers: one cut per compartment leaves them
 * standing, or they are walls of their own.
 */
export type DividerConstruction = 'cut' | 'walls' | 'none';

export function dividerConstruction(
  params: BinParams,
  interior: CompartmentInterior
): DividerConstruction {
  if (compartmentsBakeIntoShell(params, interior)) return 'cut';
  const built =
    hasMultipleCompartments(params) &&
    !isSlottedBody(params) &&
    !isPartialMask(params.cellMask) &&
    dividersFit(params.compartments, interior.innerW, interior.innerD);
  return built ? 'walls' : 'none';
}

/** The interior in plan, from its middle. */
export function interiorOutline({ innerW, innerD }: InteriorSize): ConvexRegion {
  const [x, y] = [innerW / 2, innerD / 2];
  return [
    [-x, -y],
    [x, -y],
    [x, y],
    [-x, y],
  ];
}

/**
 * The upright rectangles around what stands between the compartments, between
 * two heights above the foot of the dividers. A leaning one moves across it.
 * One that is left standing between two cavities reaches as far as they do,
 * which is past its own cells where another divider has moved.
 */
export function dividerBounds(
  params: BinParams,
  interior: CompartmentInterior,
  span: { readonly z0: number; readonly z1: number }
): readonly RegionBounds[] {
  const cavities = cutCavities(params, interior);
  if (cavities) {
    return [...cavities.values()]
      .map(cavityOutline)
      .reduce<readonly ConvexRegion[]>(
        (parts, cavity) => parts.flatMap((part) => subtractRegion(part, cavity)),
        [interiorOutline(interior)]
      )
      .map(boundsOf);
  }
  if (dividerConstruction(params, interior) === 'none') return [];
  const { innerW, innerD, interiorHeight } = interior;
  const { compartments } = params;
  const height = resolveCompartmentDividerHeight(
    compartments.dividerHeight,
    interiorHeight,
    dividersRiseIntoLip(params, interior)
  );
  const at = (z: number): readonly ConvexRegion[] =>
    dividerFootprints(compartments, innerW, innerD, height - clamp(z, 0, height));
  const upper = at(span.z1);
  return at(span.z0).map((low, i) => boundsOf([...low, ...upper[i]]));
}
