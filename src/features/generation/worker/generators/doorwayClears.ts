import type { CompartmentFilletPlan, FilletPt, FilletVertex } from './interiorFilletPlan';
import type { WallCutoutReach } from './wallCutoutBuilder';

/** A box, in the cavity frame, to clear of fillet from `zMin` up. */
export type DoorwayClear = WallCutoutReach;

interface Box {
  readonly xMin: number;
  readonly xMax: number;
  readonly yMin: number;
  readonly yMax: number;
}

const EPS = 1e-3;

/**
 * How far a clear's side stands off a junction's skin. It lands in a divider
 * between the skins of its two compartments, which stand at least a fifth of
 * the divider apart (`pen` is at most 0.4 of it).
 */
const STANDOFF_MM = 0.05;

const overlaps = (a: Box, b: Box): boolean =>
  a.xMin < b.xMax - EPS && a.xMax > b.xMin + EPS && a.yMin < b.yMax - EPS && a.yMax > b.yMin + EPS;

const contains = (outer: Box, inner: Box): boolean =>
  outer.xMin <= inner.xMin + EPS &&
  outer.xMax >= inner.xMax - EPS &&
  outer.yMin <= inner.yMin + EPS &&
  outer.yMax >= inner.yMax - EPS;

function boxOf(points: readonly FilletPt[]): Box {
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  return {
    xMin: Math.min(...xs),
    xMax: Math.max(...xs),
    yMin: Math.min(...ys),
    yMax: Math.max(...ys),
  };
}

function unit(from: FilletPt, to: FilletPt): { x: number; y: number; length: number } {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const length = Math.hypot(dx, dy);
  return { x: dx / length, y: dy / length, length };
}

/**
 * Where a convex corner's fillet ends: its rounding, which meets each side
 * where its arc turns tangent, and the skin it grows `pen` into the wall and
 * the divider on either side.
 */
function junctionZones(loop: readonly FilletVertex[], cornerRadius: number, pen: number): Box[] {
  return loop.flatMap((v, i) => {
    if (!v.convex) return [];
    const u = unit(v, loop[(i - 1 + loop.length) % loop.length]);
    const w = unit(v, loop[(i + 1) % loop.length]);
    if (u.length < EPS || w.length < EPS) return [];
    const half = Math.acos(Math.max(-1, Math.min(1, u.x * w.x + u.y * w.y))) / 2;
    if (half < EPS) return [];
    const d = Math.min(cornerRadius / Math.tan(half), u.length, w.length);
    const at = (s: number, t: number): FilletPt => ({
      x: v.x + s * u.x + t * w.x,
      y: v.y + s * u.y + t * w.y,
    });
    const zone = boxOf([at(-pen, -pen), at(d, -pen), at(d, d), at(-pen, d)]);
    return [
      {
        xMin: zone.xMin - STANDOFF_MM,
        xMax: zone.xMax + STANDOFF_MM,
        yMin: zone.yMin - STANDOFF_MM,
        yMax: zone.yMax + STANDOFF_MM,
      },
    ];
  });
}

/**
 * The cutters that end inside a junction, each grown to take every junction it
 * reaches whole, to be cleared from the cutter's bottom up.
 *
 * A rounded rim cannot carry the step that such a cut leaves on the rim plane,
 * where the fillet's skin tops out (FILLET_FAILED). A side that lands where
 * only the wall's skin runs leaves a clean seam, as each cutter's own does.
 */
export function planDoorwayClears(
  plans: readonly CompartmentFilletPlan[],
  reaches: readonly WallCutoutReach[],
  pen: number
): DoorwayClear[] {
  if (reaches.length === 0) return [];
  const zones = plans.flatMap((plan) =>
    [plan.top, ...plan.holes.map((hole) => hole.top)].flatMap((loop) =>
      junctionZones(loop, plan.cornerRadius, pen)
    )
  );
  return reaches.flatMap((reach) => {
    let box: DoorwayClear = reach;
    for (;;) {
      const cut = zones.filter((z) => overlaps(box, z) && !contains(box, z));
      if (cut.length === 0) break;
      const all = [box, ...cut];
      box = {
        xMin: Math.min(...all.map((b) => b.xMin)),
        xMax: Math.max(...all.map((b) => b.xMax)),
        yMin: Math.min(...all.map((b) => b.yMin)),
        yMax: Math.max(...all.map((b) => b.yMax)),
        zMin: reach.zMin,
      };
    }
    return box === reach ? [] : [box];
  });
}
