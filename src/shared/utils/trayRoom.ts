/** What stands beside an interior sliding tray at the height where it rests. */

import type { BinParams } from '@/shared/types/bin';
import {
  buildOverrideLookup,
  dividerFootDrift,
  findPairAwareRuns,
  overrideKey,
} from '@/shared/types/bin';
import { GRIDFINITY_SPEC } from '@/shared/printSettings';
import {
  compartmentsCanBeBuilt,
  hasMultipleCompartments,
  type CompartmentInterior,
} from '@/shared/utils/compartmentCavities';
import { crossingHalfSpan } from '@/shared/utils/dividerRailPlan';
import { hasShiftedDivider, interiorFilletBuilt } from '@/shared/utils/insideWallFloor';
import {
  INTERIOR_FILLET_FACE_RESERVE_MM,
  interiorFilletRadiusMm,
  narrowestCavitySpansMm,
} from '@/shared/utils/interiorFillet';
import { resolveCompartmentDividerHeight } from '@/shared/utils/slotMath';

/** Where a divider stands across the bin, in mm from the middle of the cavity. */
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
}

/**
 * A tray is as deep as the cavity, so only a divider's place across the bin
 * counts. `leanMm` is how far it stands above the tray, and so leans sideways.
 */
function dividerSpans(
  params: BinParams,
  { innerW, innerD }: CompartmentInterior,
  leanMm: number
): DividerSpan[] {
  const { cols, rows, cells, thickness } = params.compartments;
  const moved = buildOverrideLookup(params.compartments.dividerOverrides);
  const cellW = innerW / cols;
  const cellD = innerD / rows;
  const idAt = (col: number, row: number): number => cells[row * cols + col];
  const between = (a: number, b: number): string | null => (a === b ? null : overrideKey(a, b));
  const out: DividerSpan[] = [];
  for (let col = 1; col < cols; col++) {
    const x = col * cellW - innerW / 2;
    for (const run of findPairAwareRuns(rows, (r) => between(idAt(col - 1, r), idAt(col, r)))) {
      const override = moved.get(run.pairKey);
      const front = x + (override?.offsetStart ?? 0);
      const back = x + (override?.offsetEnd ?? 0);
      const half = crossingHalfSpan(thickness, (run.end - run.start) * cellD, back - front);
      const lean = dividerFootDrift(override, leanMm);
      out.push({
        from: Math.min(front, back) - half + Math.min(0, lean),
        to: Math.max(front, back) + half + Math.max(0, lean),
      });
    }
  }
  for (let row = 1; row < rows; row++) {
    for (const run of findPairAwareRuns(cols, (c) => between(idAt(c, row - 1), idAt(c, row)))) {
      out.push({ from: run.start * cellW - innerW / 2, to: run.end * cellW - innerW / 2 });
    }
  }
  return out;
}

/**
 * The radius that an interior fillet gives the corners of the compartment in
 * the middle, at most half that compartment's narrowest span. A shifted divider
 * moves the span, so the radius asked for stands in for it.
 */
function filletCornerMm(params: BinParams, interior: CompartmentInterior): number {
  const radius = interiorFilletRadiusMm(params);
  if (hasShiftedDivider(params)) return radius;
  const { cols, cells } = params.compartments;
  const span = narrowestCavitySpansMm(params, interior).get(cells[Math.floor(cols / 2)]);
  return Math.min(radius, ((span ?? Infinity) - INTERIOR_FILLET_FACE_RESERVE_MM) / 2);
}

/** `restZ` is measured as `interiorHeight` is. */
export function resolveTrayRoom(
  params: BinParams,
  interior: CompartmentInterior,
  restZ: number
): TrayRoom {
  const shellMm = Math.max(GRIDFINITY_SPEC.BOX_CORNER_RADIUS - params.wallThickness, 0);
  const divided = hasMultipleCompartments(params) && compartmentsCanBeBuilt(params, interior);
  // A fillet ends where the dividers do.
  const above = divided
    ? resolveCompartmentDividerHeight(params.compartments.dividerHeight, interior.interiorHeight) -
      restZ
    : Infinity;
  if (above <= 0) return { dividers: [], wallCornerMm: shellMm, dividerCornerMm: 0 };
  const dividers = divided ? dividerSpans(params, interior, above) : [];
  if (!interiorFilletBuilt(params)) return { dividers, wallCornerMm: shellMm, dividerCornerMm: 0 };
  const roundMm = Math.max(shellMm, filletCornerMm(params, interior));
  return { dividers, wallCornerMm: roundMm, dividerCornerMm: roundMm };
}
