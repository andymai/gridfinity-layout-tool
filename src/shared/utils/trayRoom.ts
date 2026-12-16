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
  compartmentsBakeIntoShell,
  compartmentsCanBeBuilt,
  hasMultipleCompartments,
  type CompartmentInterior,
} from '@/shared/utils/compartmentCavities';
import { dividerJogs } from '@/shared/utils/dividerJogs';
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

type Point = readonly [x: number, y: number];

/** Where a convex shape with these corners stands across the bin, as far as `reach` from its middle. */
function spanWithin(corners: readonly Point[], reach: number): DividerSpan | null {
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

interface DividerLine {
  readonly start: Point;
  readonly end: Point;
  /** How far it moves per mm below its top. */
  readonly lean: Point;
  /** How much further it goes at each end, in mm. */
  readonly past: number;
}

/** The corners of a divider at each of these depths below its top. It keeps its thickness square to its face. */
function dividerCorners(
  { start, end, lean, past }: DividerLine,
  thickness: number,
  depths: readonly number[]
): Point[] {
  const length = Math.hypot(end[0] - start[0], end[1] - start[1]);
  const along: Point = [(end[0] - start[0]) / length, (end[1] - start[1]) / length];
  const across: Point = [-along[1], along[0]];
  const half = (thickness / 2) * Math.hypot(1, lean[0] * across[0] + lean[1] * across[1]);
  return depths.flatMap((depth) =>
    (
      [
        [start, -past],
        [end, past],
      ] as const
    ).flatMap(([at, further]) =>
      [-half, half].map((side): Point => [
        at[0] + lean[0] * depth + along[0] * further + across[0] * side,
        at[1] + lean[1] * depth + along[1] * further + across[1] * side,
      ])
    )
  );
}

/** Beside the tray, the dividers stand between `low` and `high` below their top. */
function dividerSpans(
  params: BinParams,
  interior: CompartmentInterior,
  { low, high }: { readonly low: number; readonly high: number }
): DividerSpan[] {
  const { innerW, innerD } = interior;
  const { cols, rows, cells, thickness } = params.compartments;
  const moved = buildOverrideLookup(params.compartments.dividerOverrides);
  const cellW = innerW / cols;
  const cellD = innerD / rows;
  const idAt = (col: number, row: number): number => cells[row * cols + col];
  const between = (a: number, b: number): string | null => (a === b ? null : overrideKey(a, b));
  const reach = innerD / 2 - params.slide.clearanceMm;
  // A divider that stays between two cavities ends at the wall on both its
  // faces. One that is added ends square to itself.
  const meetsWalls = compartmentsBakeIntoShell(params, interior);
  const past = (shift: number, length: number): number =>
    meetsWalls ? (thickness / 2) * Math.abs(shift / length) : 0;

  const shapes: Point[][] = [];
  for (let col = 1; col < cols; col++) {
    const x = col * cellW - innerW / 2;
    for (const run of findPairAwareRuns(rows, (r) => between(idAt(col - 1, r), idAt(col, r)))) {
      const { offsetStart = 0, offsetEnd = 0, ...rest } = moved.get(run.pairKey) ?? {};
      const line = {
        start: [x + offsetStart, run.start * cellD - innerD / 2],
        end: [x + offsetEnd, run.end * cellD - innerD / 2],
        lean: [dividerFootDrift(rest, 1), 0],
        past: past(offsetEnd - offsetStart, (run.end - run.start) * cellD),
      } as const;
      shapes.push(dividerCorners(line, thickness, [low, high]));
    }
  }
  for (let row = 1; row < rows; row++) {
    const y = row * cellD - innerD / 2;
    for (const run of findPairAwareRuns(cols, (c) => between(idAt(c, row - 1), idAt(c, row)))) {
      const { offsetStart = 0, offsetEnd = 0, ...rest } = moved.get(run.pairKey) ?? {};
      const line = {
        start: [run.start * cellW - innerW / 2, y + offsetStart],
        end: [run.end * cellW - innerW / 2, y + offsetEnd],
        lean: [0, dividerFootDrift(rest, 1)],
        past: past(offsetEnd - offsetStart, (run.end - run.start) * cellW),
      } as const;
      shapes.push(dividerCorners(line, thickness, [low, high]));
    }
  }
  for (const { x0, y0, x1, y1 } of dividerJogs(params, innerW, innerD)) {
    const xs = [Math.min(x0, x1) - thickness / 2, Math.max(x0, x1) + thickness / 2];
    const ys = [Math.min(y0, y1) - thickness / 2, Math.max(y0, y1) + thickness / 2];
    shapes.push(xs.flatMap((x) => ys.map((y): Point => [x, y])));
  }
  return shapes.map((corners) => spanWithin(corners, reach)).filter((span) => span !== null);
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
    ? resolveCompartmentDividerHeight(params.compartments.dividerHeight, interior.interiorHeight)
    : Infinity;
  const open = {
    dividers: [],
    wallCornerMm: shellMm,
    dividerCornerMm: 0,
    cornerBehindDividerMm: shellMm,
  };
  if (dividerTop <= tray.restZ) return open;
  const dividers = divided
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
