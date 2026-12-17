/** Convex outlines in plan, and the parts that two of them share. */

import { polygonArea } from '@/shared/utils/polygon';

export type PlanPoint = readonly [x: number, y: number];

/** The corners of a convex outline, counter-clockwise. */
export type ConvexRegion = readonly PlanPoint[];

/** The upright rectangle around an outline. */
export interface RegionBounds {
  readonly x0: number;
  readonly x1: number;
  readonly y0: number;
  readonly y1: number;
}

const EPS_MM = 1e-9;

/** How far a point lies to the left of the line from `a` to `b`. */
function leftOf([ax, ay]: PlanPoint, [bx, by]: PlanPoint, [x, y]: PlanPoint): number {
  return ((bx - ax) * (y - ay) - (by - ay) * (x - ax)) / Math.hypot(bx - ax, by - ay);
}

function clipToLeft(region: ConvexRegion, a: PlanPoint, b: PlanPoint): ConvexRegion {
  const kept: PlanPoint[] = [];
  region.forEach((to, i) => {
    const from = region[(i + region.length - 1) % region.length];
    const before = leftOf(a, b, from);
    const after = leftOf(a, b, to);
    if (before >= 0 !== after >= 0) {
      const t = before / (before - after);
      kept.push([from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t]);
    }
    if (after >= 0) kept.push(to);
  });
  return kept;
}

const edgesOf = (region: ConvexRegion): readonly (readonly [PlanPoint, PlanPoint])[] =>
  region.map((a, i) => [a, region[(i + 1) % region.length]]);

export function regionArea(region: ConvexRegion): number {
  return polygonArea(region.map(([x, y]) => ({ x, y })));
}

export function boundsOf(region: ConvexRegion): RegionBounds {
  const xs = region.map(([x]) => x);
  const ys = region.map(([, y]) => y);
  return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
}

/** Whether a point lies within an outline or on it. */
export function regionHolds(region: ConvexRegion, point: PlanPoint): boolean {
  return edgesOf(region).every(([from, to]) => leftOf(from, to, point) >= -EPS_MM);
}

export function intersectRegions(a: ConvexRegion, b: ConvexRegion): ConvexRegion {
  return edgesOf(b).reduce((rest, [from, to]) => clipToLeft(rest, from, to), a);
}

/**
 * The widest straight gap between two outlines, square to a side of either one.
 * Negative where they overlap. Two outlines that are closest at a corner of
 * each can be further apart than this.
 */
export function gapBetween(a: ConvexRegion, b: ConvexRegion): number {
  const beyondSides = (region: ConvexRegion, other: ConvexRegion): number =>
    Math.max(
      ...edgesOf(region).map(([from, to]) =>
        Math.min(...other.map((point) => -leftOf(from, to, point)))
      )
    );
  return Math.max(beyondSides(a, b), beyondSides(b, a));
}

/** What is left of a region without a hole, as convex parts that do not overlap. */
export function subtractRegion(region: ConvexRegion, hole: ConvexRegion): readonly ConvexRegion[] {
  if (gapBetween(region, hole) > -EPS_MM) return [region];
  const parts: ConvexRegion[] = [];
  let rest = region;
  for (const [from, to] of edgesOf(hole)) {
    const outside = clipToLeft(rest, to, from);
    if (regionArea(outside) > EPS_MM) parts.push(outside);
    rest = clipToLeft(rest, from, to);
  }
  return parts;
}
