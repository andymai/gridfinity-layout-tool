import type { BinParams, Cutout } from '@/shared/types/bin';
import { isRaisedShapeKind } from '@/shared/types/bin';
import { resolveFloorRaises } from './floorRaisePlan';

/** How far a post's root sinks into the floor, so the fuse overlaps real volume. */
export const RAISED_ROOT_OVERLAP_MM = 0.2;

const EDGE_EPS_MM = 1e-3;

/** Each compartment cell's floor raise, on the cavity-centred frame. */
export interface FloorRaiseGrid {
  readonly cols: number;
  readonly rows: number;
  readonly cellW: number;
  readonly cellD: number;
  readonly originX: number;
  readonly originY: number;
  /** Raise (mm) of each cell, row by row from the front left; 0 for none. */
  readonly raise: readonly number[];
  /** Half a divider: a box that reaches no further into a cell stands on the divider. */
  readonly slack: number;
}

export interface Box2D {
  readonly xMin: number;
  readonly xMax: number;
  readonly yMin: number;
  readonly yMax: number;
}

export function floorRaiseGrid(
  params: BinParams,
  innerW: number,
  innerD: number,
  floorZ: number,
  ceilingZ: number
): FloorRaiseGrid | undefined {
  const raises = resolveFloorRaises(params, floorZ, ceilingZ);
  if (raises.size === 0) return undefined;
  const { cols, rows, cells, thickness } = params.compartments;
  return {
    cols,
    rows,
    cellW: innerW / cols,
    cellD: innerD / rows,
    originX: -innerW / 2,
    originY: -innerD / 2,
    raise: cells.map((id) => raises.get(id) ?? 0),
    slack: thickness / 2,
  };
}

function cellSpan(min: number, max: number, size: number, count: number, slack: number): number[] {
  const clamp = (i: number): number => Math.min(count - 1, Math.max(0, i));
  // A box that ends on a cell's edge does not stand over that cell. The kernel's
  // bounds carry a tolerance, so the edge test allows a micrometre.
  let first = clamp(Math.floor((min + slack + EDGE_EPS_MM) / size));
  let last = clamp(Math.ceil((max - slack - EDGE_EPS_MM) / size) - 1);
  // A box no wider than a divider, on a cell edge.
  if (last < first) first = last = clamp(Math.floor((min + max) / 2 / size));
  const out: number[] = [];
  for (let i = first; i <= last; i++) out.push(i);
  return out;
}

/**
 * The raises of the cells a box in the cavity-centred frame stands over,
 * reduced by `pick`: the lowest floor is the one a root must reach.
 */
export function raiseUnder(
  grid: FloorRaiseGrid | undefined,
  box: Box2D,
  pick: (a: number, b: number) => number
): number {
  if (!grid) return 0;
  const cols = cellSpan(
    box.xMin - grid.originX,
    box.xMax - grid.originX,
    grid.cellW,
    grid.cols,
    grid.slack
  );
  const rows = cellSpan(
    box.yMin - grid.originY,
    box.yMax - grid.originY,
    grid.cellD,
    grid.rows,
    grid.slack
  );
  let out: number | undefined;
  for (const row of rows) {
    for (const col of cols) {
      const raise = grid.raise[row * grid.cols + col] ?? 0;
      out = out === undefined ? raise : pick(out, raise);
    }
  }
  return out ?? 0;
}
/**
 * The shapes the generator builds, each as the pocket tool for its post: the
 * height clamped under the ceiling and lengthened by the root overlap, and the
 * pocket-only fields stripped. Clearance would grow a post, lean is not
 * supported yet, and a finger, split, cradle, depth mode or open side describes
 * a cavity.
 */
export function raisedBuildList(
  shapes: readonly Cutout[] | undefined,
  frame: { readonly floorZ: number; readonly ceilingZ: number }
): Cutout[] {
  const room = frame.ceilingZ - frame.floorZ;
  if (!shapes || room <= 0) return [];
  const out: Cutout[] = [];
  for (const c of shapes) {
    if (c.hidden === true || !isRaisedShapeKind(c.shape)) continue;
    const height = Math.min(c.cutDepth, room);
    if (!(height > 0)) continue;
    const {
      finger: _finger,
      split: _split,
      cradle: _cradle,
      depthMode: _depthMode,
      floorMm: _floorMm,
      openSides: _openSides,
      ...rest
    } = c;
    const flare = c.chamferWidth ?? 0;
    out.push({
      ...rest,
      cutDepth: height + RAISED_ROOT_OVERLAP_MM,
      clearance: 0,
      leanDeg: 0,
      // The root sits below the floor top by the overlap, so the flare starts
      // there too. Widening it by the overlap meets the floor at the width set.
      chamferWidth: flare > 0 ? flare + RAISED_ROOT_OVERLAP_MM : 0,
    });
  }
  return out;
}

/** The shapes that build together: an ungrouped shape with its copies, or a group. */
export function raisedBuildUnits(list: readonly Cutout[]): Cutout[][] {
  const units: Cutout[][] = [];
  const groups = new Map<string, Cutout[]>();
  for (const c of list) {
    if (c.groupId === null) {
      units.push([c]);
      continue;
    }
    const members = groups.get(c.groupId);
    if (members) {
      members.push(c);
      continue;
    }
    const fresh = [c];
    groups.set(c.groupId, fresh);
    units.push(fresh);
  }
  return units;
}
