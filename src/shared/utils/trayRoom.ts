/** What stands beside an interior sliding tray at the height where it rests. */

import type { BinParams } from '@/shared/types/bin';
import { GRIDFINITY_SPEC } from '@/shared/printSettings';
import {
  compartmentsBakeIntoShell,
  compartmentsCanBeBuilt,
  dividedInterior,
  dividersRiseIntoLip,
  hasMultipleCompartments,
  type CompartmentInterior,
} from '@/shared/utils/compartmentCavities';
import { cavityOutline } from '@/shared/utils/cavityCorners';
import {
  boundsOf,
  subtractRegion,
  type ConvexRegion,
  type PlanPoint,
} from '@/shared/utils/convexRegion';
import { dividerFootprints } from '@/shared/utils/dividerRuns';
import {
  builtFloorRaises,
  hasShiftedDivider,
  interiorFilletBuilt,
} from '@/shared/utils/insideWallFloor';
import {
  INTERIOR_FILLET_FACE_RESERVE_MM,
  INTERIOR_FILLET_HEADROOM_MM,
  MIN_BUILT_FILLET_MM,
  interiorFilletRadiusMm,
  narrowestCavitySpansMm,
} from '@/shared/utils/interiorFillet';
import { resolveBinFloorMm, resolveCompartmentDividerHeight } from '@/shared/utils/slotMath';

/** Where a divider stands across the bin beside the tray, in mm from the middle of the cavity. */
export interface DividerSpan {
  readonly from: number;
  readonly to: number;
}

export interface TrayRoom {
  readonly dividers: readonly DividerSpan[];
  /** How round the cavity's upright corners are where two walls of the bin meet, in mm. */
  readonly wallCornerMm: number;
  /** How round they are where a divider meets a wall: sharp, unless a fillet is built. */
  readonly dividerCornerMm: number;
  /**
   * How round the bin's own corners stay behind a divider that is a wall of its
   * own. 0 where each compartment is cut by itself, and the corners are none of
   * the middle one's.
   */
  readonly cornerBehindDividerMm: number;
}

/** Where a convex shape with these corners stands across the bin, as far as `reach` from its middle. */
function spanWithin(corners: readonly PlanPoint[], reach: number): DividerSpan | null {
  const xs: number[] = [];
  corners.forEach(([ax, ay], i) => {
    if (Math.abs(ay) <= reach) xs.push(ax);
    for (const [bx, by] of corners.slice(i + 1)) {
      for (const y of [-reach, reach]) {
        if ((ay - y) * (by - y) < 0) xs.push(ax + ((bx - ax) * (y - ay)) / (by - ay));
      }
    }
  });
  return xs.length === 0 ? null : { from: Math.min(...xs), to: Math.max(...xs) };
}

/** Beside the tray, the dividers stand between `low` and `high` below their top. */
function dividerSpans(
  params: BinParams,
  interior: CompartmentInterior,
  { low, high }: { readonly low: number; readonly high: number }
): DividerSpan[] {
  const { compartments } = params;
  const { innerW, innerD } = interior;
  const reach = innerD / 2 - params.slide.clearanceMm;
  const { cavities } = dividedInterior(params, interior);
  if (cavities) {
    const strip: ConvexRegion = [
      [-innerW / 2, -reach],
      [innerW / 2, -reach],
      [innerW / 2, reach],
      [-innerW / 2, reach],
    ];
    return [...cavities.values()]
      .map(cavityOutline)
      .reduce<readonly ConvexRegion[]>(
        (standing, cavity) => standing.flatMap((part) => subtractRegion(part, cavity)),
        [strip]
      )
      .map(boundsOf)
      .map(({ x0, x1 }) => ({ from: x0, to: x1 }));
  }
  // A leaning wall can pass the strip between the two heights, so both outlines count as one shape.
  const lower = dividerFootprints(compartments, innerW, innerD, high);
  return dividerFootprints(compartments, innerW, innerD, low)
    .map((outline, i) => spanWithin([...outline, ...lower[i]], reach))
    .filter((span) => span !== null);
}

/**
 * The most that an interior fillet rounds the corners of the compartment in the
 * middle: half that compartment's narrowest span, or nothing where its floor is
 * too close to the top of the fillet. A shifted divider can put any compartment
 * there.
 */
function filletCornerMm(params: BinParams, interior: CompartmentInterior, topMm: number): number {
  if (!interiorFilletBuilt(params)) return 0;
  const { cols, cells } = params.compartments;
  const floorMm = resolveBinFloorMm(params);
  const raises = builtFloorRaises(params, floorMm, interior.interiorHeight);
  const spans = narrowestCavitySpansMm(params, interior, 'out');
  const inTheMiddle = hasShiftedDivider(params) ? [...spans.keys()] : [cells[Math.floor(cols / 2)]];
  const rounded = inTheMiddle.filter(
    (id) =>
      topMm - floorMm - (raises.get(id) ?? 0) - INTERIOR_FILLET_HEADROOM_MM >= MIN_BUILT_FILLET_MM
  );
  const span = Math.max(0, ...rounded.map((id) => spans.get(id) ?? Infinity));
  return Math.min(
    interiorFilletRadiusMm(params),
    Math.max(0, (span - INTERIOR_FILLET_FACE_RESERVE_MM) / 2)
  );
}

/** The tray's heights are measured as `interiorHeight` is. */
export function resolveTrayRoom(
  params: BinParams,
  interior: CompartmentInterior,
  tray: { readonly restZ: number; readonly topZ: number }
): TrayRoom {
  const shellMm = Math.max(GRIDFINITY_SPEC.BOX_CORNER_RADIUS - params.wallThickness, 0);
  const divided = hasMultipleCompartments(params) && compartmentsCanBeBuilt(params, interior);
  // A fillet ends where the dividers do.
  const dividerTop = divided
    ? resolveCompartmentDividerHeight(
        params.compartments.dividerHeight,
        interior.interiorHeight,
        dividersRiseIntoLip(params, interior)
      )
    : Infinity;
  const open = {
    dividers: [],
    wallCornerMm: shellMm,
    dividerCornerMm: 0,
    cornerBehindDividerMm: shellMm,
  };
  if (dividerTop <= tray.restZ) return open;
  // An opening in the dividers can let the tray through.
  const closed = !(params.walls.enabled && params.walls.interior.enabled);
  const dividers =
    divided && closed
      ? dividerSpans(params, interior, {
          low: Math.max(0, dividerTop - tray.topZ),
          high: dividerTop - tray.restZ,
        })
      : [];
  const cornerBehindDividerMm = compartmentsBakeIntoShell(params, interior) ? 0 : shellMm;
  const filletMm = filletCornerMm(params, interior, Math.min(dividerTop, interior.interiorHeight));
  if (filletMm === 0) return { ...open, dividers, cornerBehindDividerMm };
  const roundMm = Math.max(shellMm, filletMm);
  return { dividers, wallCornerMm: roundMm, dividerCornerMm: roundMm, cornerBehindDividerMm };
}
