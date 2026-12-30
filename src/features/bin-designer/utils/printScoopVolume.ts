import type { BinParams } from '@/features/bin-designer/types';
import { GRIDFINITY } from '@/features/bin-designer/constants/gridfinity';
import {
  getCompartmentBounds,
  straightWallShifts,
} from '@/features/bin-designer/utils/compartments';
import { baseWallHeight } from '@/shared/printSettings/gridfinityGeometry';
import { isRectangularCompartment } from '@/shared/types/bin';
import type { RegionBounds } from '@/shared/utils/convexRegion';
import { scoopRampsApply } from '@/shared/utils/insideWallObstacles';
import {
  computeInteriorHeight,
  resolveScoopLipOffset,
  resolveScoopPlacement,
  resolveScoopProfile,
  resolveScoopSides,
  scoopFrameHeights,
} from '@/shared/utils/scoopCalculations';
import { resolveBinFloorMm } from '@/shared/utils/slotMath';
import { builtCompartmentFloorRaiseMm } from './compartmentFloorRaise';
import { lipSupportArea } from './printLabelTabVolume';

export interface ScoopRamp {
  readonly volumeMm3: number;
  /** The floor under the ramp, centred on the interior (mm). */
  readonly foot: RegionBounds;
}

/**
 * The scoop ramps, with the material (mm³) that each adds: the wedge under its arc, spanning the merged
 * extent of every compartment the builder actually ramps. Mirrors
 * `buildScoopRamps` compartment by compartment: standard style only, one ramp
 * per rectangular, untilted compartment on the chosen side, placed on the
 * design's own wall thickness (the style constant above is what the shell model
 * was calibrated on; the pipeline builds `params.wallThickness`). A curved arc
 * leaves (1 − π/4)·run·height under it, a straight bevel half the rectangle;
 * a ramp with a lip filler also climbs to the wall top across `lipOffset`,
 * less the lip support it lands inside. A ramp on an interior
 * side starts on the divider's face, and its span ends on the side dividers'
 * centrelines, so the half-thickness it shares with each end divider is
 * already priced there and comes off here.
 */
export function scoopRamps(params: BinParams, outerW: number, outerD: number): ScoopRamp[] {
  if (!scoopRampsApply(params)) return [];
  const { rows, cols, cells, thickness } = params.compartments;
  const wall = params.wallThickness;

  const innerW = outerW - 2 * wall;
  const innerD = outerD - 2 * wall;

  const hasLip = params.base.stackingLip;
  const totalH = params.height * params.heightUnitMm;
  const boxWallHeight = baseWallHeight(params.base, totalH);
  const floorZ = resolveBinFloorMm(params);
  const boxInteriorHeight = computeInteriorHeight(
    boxWallHeight,
    hasLip,
    GRIDFINITY.LIP_SMALL_TAPER
  );
  const sides = resolveScoopSides(params.scoop);
  const grid = { cols, rows, innerW, innerD };

  const ramps: ScoopRamp[] = [];
  const seen = new Set<number>();
  for (const compId of cells) {
    if (seen.has(compId)) continue;
    seen.add(compId);
    if (!isRectangularCompartment(params.compartments, compId)) continue;
    const bounds = getCompartmentBounds(params.compartments, compId);
    if (!bounds) continue;
    const shifts = straightWallShifts(params.compartments, compId, bounds);
    if (!shifts) continue;
    const frame = scoopFrameHeights(
      boxWallHeight,
      boxInteriorHeight,
      floorZ + builtCompartmentFloorRaiseMm(params, compId)
    );

    // Summed per wall. Ramps on adjacent walls share the corner between them,
    // which this counts twice — under 1% of a bin's volume at the worst case
    // (all four walls), and well inside what an estimate built from wedge areas
    // and a void fraction already claims.
    for (const side of sides) {
      const placement = resolveScoopPlacement(side, bounds, grid, shifts);
      const { span, depth, isOuter, edge, runSign, alongCenter } = placement;
      const lipOffset = resolveScoopLipOffset(
        params.scoop,
        depth,
        isOuter,
        hasLip,
        frame.wallHeight,
        frame.interiorHeight,
        wall
      );
      const profile = resolveScoopProfile(
        params.scoop,
        depth,
        isOuter,
        hasLip,
        frame.wallHeight,
        frame.interiorHeight,
        lipOffset
      );
      if (!profile) continue;

      const wedge =
        profile.style === 'curved'
          ? (1 - Math.PI / 4) * profile.run * profile.height
          : 0.5 * profile.run * profile.height;
      const lipStrip = lipOffset > 0 ? lipOffset * frame.wallHeight - lipSupportArea(wall) : 0;
      const dividerEnds =
        side === 'front' || side === 'back'
          ? (bounds.minCol > 0 ? 1 : 0) + (bounds.maxCol < cols - 1 ? 1 : 0)
          : (bounds.minRow > 0 ? 1 : 0) + (bounds.maxRow < rows - 1 ? 1 : 0);
      const exposedSpan = Math.max(0, span - (thickness / 2) * dividerEnds);
      const toe = edge + runSign * (lipOffset + profile.run);
      const run = [Math.min(edge, toe), Math.max(edge, toe)] as const;
      const along = [alongCenter - span / 2, alongCenter + span / 2] as const;
      const [x, y] = placement.runsAlongY ? [along, run] : [run, along];
      ramps.push({
        volumeMm3: (wedge + lipStrip) * exposedSpan,
        foot: { x0: x[0], x1: x[1], y0: y[0], y1: y[1] },
      });
    }
  }
  return ramps;
}
