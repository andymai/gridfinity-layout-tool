/**
 * Where each finger scoop ramp stands, without building it. The ramp builder
 * and the floor and divider pattern keep-outs both read this, so a pattern hole
 * cannot land in a ramp the builder placed somewhere else.
 */
import { isNestingBase, isRectangularCompartment, straightWallShifts } from '@/shared/types/bin';
import type { BinParams, ScoopSide, ScoopStyle } from '@/shared/types/bin';
import { isPartialMask } from '@/shared/utils/cellMask';
import {
  computeInteriorHeight,
  resolveScoopLipOffset,
  resolveScoopPlacement,
  resolveScoopProfile,
  resolveScoopSides,
  scoopArcAnchors,
  scoopFaceOffset,
  scoopFrameHeights,
} from '@/shared/utils/scoopCalculations';
import type { ScoopPlacement } from '@/shared/utils/scoopCalculations';
import { findCompartmentBounds } from './compartmentBuilder';
import { LIP_SMALL_TAPER, LIP_TAPER_WIDTH } from './generatorConstants';
import { taperInsetAt } from './overhang';
import type { ResolvedTaper } from './overhang';
import type { BinDimensions } from './pipeline/types';
import type { WallCutoutReach } from './wallCutoutBuilder';

/**
 * Whether ramps are built for this bin at all. A ramp needs solid material to
 * rest on. `liteFloorOpen`, not `lightweight`: the interior mode and a spacer
 * leave nothing under the ramp but cup recesses, while the underside relief
 * keeps the floor a standard bin has. The scoop does not declare
 * `supportsCellMask`, so a custom shape never takes one either.
 */
export function scoopRampsApply(params: BinParams, dim: BinDimensions): boolean {
  return (
    params.scoop.enabled &&
    params.style === 'standard' &&
    !isPartialMask(params.cellMask) &&
    !isNestingBase(params.base) &&
    !dim.isSlotted &&
    !dim.liteFloorOpen
  );
}

export interface ScoopRampPlan {
  readonly compId: number;
  readonly side: ScoopSide;
  readonly placement: ScoopPlacement;
  /** The compartment's floor top, raised or not: the profile's local Z=0. */
  readonly floorZ: number;
  /** Wall height measured from that floor. */
  readonly wallHeight: number;
  readonly lipOffset: number;
  readonly height: number;
  readonly style: ScoopStyle;
  readonly arcTop: number;
  readonly floorStart: number;
  /** Measured from `floorStart`. */
  readonly run: number;
  /** How far a tapered outer wall has leaned inboard at a height above the floor. */
  readonly wallAt: (zAboveFloor: number) => number;
}

/** One ramp per compartment for each scooped wall, in the cavity frame. */
export function planScoopRamps(
  params: BinParams,
  innerW: number,
  innerD: number,
  wallHeight: number,
  wallThickness: number,
  floorZ: number,
  floorRaiseFor: (compartmentId: number) => number,
  taper: ResolvedTaper | null
): ScoopRampPlan[] {
  const hasLip = params.base.stackingLip;
  // The profile is authored with its floor at local Z=0 and the solid lifted
  // onto the interior floor, so every height here is measured from that floor,
  // which a raised compartment moves up.
  const interiorHeightRaw = computeInteriorHeight(wallHeight, hasLip, LIP_SMALL_TAPER);
  const { cols, rows, cells } = params.compartments;
  const sides = resolveScoopSides(params.scoop);

  const seen = new Set<number>();
  const plans: ScoopRampPlan[] = [];
  for (const compId of cells) {
    if (seen.has(compId)) continue;
    seen.add(compId);

    // A merged L, S or U has no one wall for a ramp: the bounding-box wall
    // crosses the notch into a neighbour.
    if (!isRectangularCompartment(params.compartments, compId)) continue;

    const bounds = findCompartmentBounds(compId, cols, rows, cells);
    if (!bounds) continue;

    // Ramps assume a rectangular floor. A wall moved straight keeps one, just
    // a different one; a tilted, leaning or jogging side does not, and the
    // UI says so. Silently skip those.
    const shifts = straightWallShifts(params.compartments, compId, bounds);
    if (!shifts) continue;

    const compFloorZ = floorZ + floorRaiseFor(compId);
    const frame = scoopFrameHeights(wallHeight, interiorHeightRaw, compFloorZ);

    for (const side of sides) {
      const placement = resolveScoopPlacement(side, bounds, { cols, rows, innerW, innerD }, shifts);
      const { depth, isOuter } = placement;

      const lipOffset = resolveScoopLipOffset(
        params.scoop,
        depth,
        isOuter,
        hasLip,
        frame.wallHeight,
        frame.interiorHeight,
        wallThickness,
        LIP_TAPER_WIDTH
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

      // The profile is authored against the rim-anchored cavity edge, but a
      // tapered outer wall leans inboard toward the floor, so the arc is drawn
      // on the wall's own inset at each height plus its bulge. Anchoring it on
      // the wall only at the top is not enough: a quarter-ellipse leaves the
      // wall vertically and the wall leans away faster than the arc curves,
      // which buries the top of the arc for the envelope clip to shave off.
      // The bulge is never negative, so the arc never re-enters the wall.
      // Dividers are vertical, so an interior compartment never shifts.
      const wallAt = (zAboveFloor: number): number =>
        taper && isOuter
          ? taperInsetAt(taper, taper[side], compFloorZ + zAboveFloor, wallHeight)
          : 0;
      const { arcTop, floorStart } = scoopArcAnchors(
        lipOffset,
        wallAt(profile.height),
        wallAt(0),
        scoopFaceOffset(isOuter, params.compartments.thickness)
      );
      // The resolved run was clamped to the compartment depth from `lipOffset`;
      // re-clamp from where the arc reaches the floor so its end still stops
      // short of the opposite wall or divider.
      const run = Math.min(profile.run, depth - 0.5 - floorStart);
      if (run < 1) continue;

      plans.push({
        compId,
        side,
        placement,
        floorZ: compFloorZ,
        wallHeight: frame.wallHeight,
        lipOffset,
        height: profile.height,
        style: profile.style,
        arcTop,
        floorStart,
        run,
        wallAt,
      });
    }
  }
  return plans;
}

/**
 * How far a ramp on an upright wall stands above its floor `s` mm in from that
 * wall: the lip filler against a lipped wall, the ledge out to the arc, then the arc.
 */
function rampTopAt(plan: ScoopRampPlan, s: number): number {
  if (plan.lipOffset > 0 && s <= plan.lipOffset) return Math.max(plan.wallHeight, plan.height);
  if (s <= plan.arcTop) return plan.height;
  const t = Math.min(1, (s - plan.arcTop) / (plan.floorStart + plan.run - plan.arcTop));
  return plan.style === 'curved'
    ? plan.height * (1 - Math.sqrt(1 - (1 - t) ** 2))
    : plan.height * (1 - t);
}

/**
 * Whether a wall cutout's cutter, grown by `margin` on every side, takes any of
 * a ramp on an upright wall, its lip filler included. The ramp only falls away
 * from its wall, so inside the cutter's run its tallest point is the one nearest
 * the wall.
 */
export function rampMeetsCutout(
  plan: ScoopRampPlan,
  reach: WallCutoutReach,
  wallPenetration: number,
  margin: number
): boolean {
  const { span, alongCenter, edge, runsAlongY, runSign } = plan.placement;
  const [alongLo, alongHi] = runsAlongY ? [reach.xMin, reach.xMax] : [reach.yMin, reach.yMax];
  const halfSpan = span / 2 + wallPenetration;
  if (alongHi + margin <= alongCenter - halfSpan || alongLo - margin >= alongCenter + halfSpan) {
    return false;
  }
  const [acrossLo, acrossHi] = runsAlongY ? [reach.yMin, reach.yMax] : [reach.xMin, reach.xMax];
  const inA = runSign * (acrossLo - edge);
  const inB = runSign * (acrossHi - edge);
  const nearest = Math.max(Math.min(inA, inB) - margin, -wallPenetration);
  const farthest = Math.max(inA, inB) + margin;
  if (farthest <= -wallPenetration || nearest >= plan.floorStart + plan.run) return false;
  return plan.floorZ + rampTopAt(plan, nearest) > reach.zMin - margin;
}
