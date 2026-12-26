/**
 * Islands that touch the outline around them, or one that does. Such an island
 * is not a hole in the outline but a notch out of its edge, and it can cut the
 * outline into several pieces.
 *
 * Works in the drawing's own units, before the import scales them to
 * millimetres, so every tolerance is a share of the drawing's size.
 */

import polygonClipping, { type MultiPolygon, type Ring } from 'polygon-clipping';
import type { PathPoint } from '@/features/bin-designer/types';
import { cleanOutline, NO_CLEANUP } from '@/shared/outlineCleanup';
import { EdgeGrid, outlinesComeWithin, polylineCrosses } from '@/shared/utils/outlineSegments';
import { flattenPath } from '@/shared/utils/pathGeometryBezier';
import { polygonArea } from '@/shared/utils/polygon';

interface Pt {
  readonly x: number;
  readonly y: number;
}

/**
 * How far apart two edges drawn as one can lie, as a share of the drawing's
 * size: the rounding of the file, and two flattenings of one curve.
 */
const CONTACT_SHARE = 1e-4;
/** The size a region is fitted with curves at, where the fit strays by 0.02 at most. */
const FIT_SIZE = 100;

export const contactGap = (size: number): number => size * CONTACT_SHARE;

const curved = (path: readonly PathPoint[]): boolean =>
  path.some((p) => p.handleIn !== null || p.handleOut !== null);

const toRing = (points: readonly Pt[]): Ring => points.map((p): [number, number] => [p.x, p.y]);

/** Without the first point that polygon-clipping repeats to close a ring. */
const fromRing = (ring: Ring): Pt[] => ring.slice(0, -1).map(([x, y]) => ({ x, y }));

function perimeter(points: readonly Pt[]): number {
  return points.reduce((sum, p, i) => {
    const q = points[(i + 1) % points.length];
    return sum + Math.hypot(q.x - p.x, q.y - p.y);
  }, 0);
}

const isSliver = (points: readonly Pt[], gap: number): boolean =>
  polygonArea(points) < gap * perimeter(points);

function contactOf(
  v: Pt,
  ring: readonly Pt[],
  grid: EdgeGrid,
  gap: number
): { readonly corner: Pt } | { readonly edge: number; readonly along: number } | null {
  const near: number[] = [];
  grid.collect(v, v, gap, near);
  let edge = -1;
  let along = 0;
  for (const e of near) {
    const p = ring[e];
    const q = ring[(e + 1) % ring.length];
    if (Math.hypot(v.x - p.x, v.y - p.y) <= gap) return { corner: p };
    if (Math.hypot(v.x - q.x, v.y - q.y) <= gap) return { corner: q };
    const length = Math.hypot(q.x - p.x, q.y - p.y);
    if (length === 0) continue;
    const t = ((v.x - p.x) * (q.x - p.x) + (v.y - p.y) * (q.y - p.y)) / length;
    const off = Math.abs((v.x - p.x) * (q.y - p.y) - (v.y - p.y) * (q.x - p.x)) / length;
    if (off > gap || t <= 0 || t >= length) continue;
    edge = e;
    along = t;
  }
  return edge < 0 ? null : { edge, along };
}

/**
 * The rings with every edge that two of them share made of the same points, so
 * a boolean sees one edge there and not two that weave across each other.
 */
function welded(rings: readonly (readonly Pt[])[], gap: number): Pt[][] {
  const snapped: { readonly ring: Pt[]; readonly grid: EdgeGrid }[] = [];
  for (const points of rings) {
    const ring = points.map((v) => {
      for (const other of snapped) {
        const contact = contactOf(v, other.ring, other.grid, gap);
        if (contact && 'corner' in contact) return contact.corner;
      }
      return v;
    });
    snapped.push({ ring, grid: new EdgeGrid(ring, gap) });
  }
  return snapped.map(({ ring, grid }, r) => {
    const added = new Map<number, { readonly v: Pt; readonly along: number }[]>();
    snapped.forEach((other, o) => {
      if (o === r) return;
      for (const v of other.ring) {
        const contact = contactOf(v, ring, grid, gap);
        if (!contact || 'corner' in contact) continue;
        const { edge, along } = contact;
        added.set(edge, [...(added.get(edge) ?? []), { v, along }]);
      }
    });
    return ring.flatMap((p, i) => [
      p,
      ...(added.get(i) ?? []).sort((a, b) => a.along - b.along).map(({ v }) => v),
    ]);
  });
}

function without(
  outline: readonly Pt[],
  islands: readonly (readonly Pt[])[],
  gap: number
): MultiPolygon | null {
  const [base, ...cutters] = welded([outline, ...islands], gap).map((ring) => [toRing(ring)]);
  try {
    return polygonClipping
      .difference(base, ...cutters)
      .filter(([ring]) => !isSliver(fromRing(ring), gap));
  } catch {
    // polygon-clipping throws on edges it cannot order; the caller keeps the rings as drawn.
    return null;
  }
}

/** Whether a ring that touches `outline` still lies inside it, and is not the same ring again. */
export function liesWithin(
  ring: readonly PathPoint[],
  outline: readonly PathPoint[],
  gap: number
): boolean {
  const inner = flattenPath(ring, gap / 2);
  const outer = flattenPath(outline, gap / 2);
  // A ring that crosses itself has no clear inside, and is slow to subtract.
  if (polylineCrosses(inner) || polylineCrosses(outer)) return false;
  return without(inner, [outer], gap)?.length === 0 && without(outer, [inner], gap)?.length !== 0;
}

interface NotchedPocket {
  readonly path: PathPoint[];
  readonly holes: PathPoint[][];
}

const corner = ({ x, y }: Pt): PathPoint => ({
  x,
  y,
  handleIn: null,
  handleOut: null,
  symmetric: false,
});

function asPocket(rings: readonly Pt[][], curves: boolean): NotchedPocket {
  const [outline, ...holes] = rings;
  if (curves) {
    const xs = outline.map((p) => p.x);
    const ys = outline.map((p) => p.y);
    const x0 = Math.min(...xs);
    const y0 = Math.min(...ys);
    const scale = FIT_SIZE / Math.max(Math.max(...xs) - x0, Math.max(...ys) - y0);
    const enlarged = (ring: readonly Pt[]): Pt[] =>
      ring.map((p) => ({ x: (p.x - x0) * scale, y: (p.y - y0) * scale }));
    const fitted = cleanOutline(
      { outline: enlarged(outline), holes: holes.map(enlarged) },
      { ...NO_CLEANUP, curves: true }
    );
    if (fitted) {
      const back = (path: readonly PathPoint[]): PathPoint[] =>
        path.map((p) => ({
          ...p,
          x: p.x / scale + x0,
          y: p.y / scale + y0,
          handleIn: p.handleIn && { dx: p.handleIn.dx / scale, dy: p.handleIn.dy / scale },
          handleOut: p.handleOut && { dx: p.handleOut.dx / scale, dy: p.handleOut.dy / scale },
        }));
      return { path: back(fitted.path), holes: fitted.holes.map(back) };
    }
  }
  return { path: outline.map(corner), holes: holes.map((hole) => hole.map(corner)) };
}

/**
 * The pockets that `islands` leave of `outline`, and the islands that stand
 * clear of the edge, which stay islands. Null when none touches the edge, or
 * when the boolean fails.
 */
export function notchPocket(
  outline: readonly PathPoint[],
  islands: readonly PathPoint[][],
  gap: number
): { readonly pieces: NotchedPocket[]; readonly clear: PathPoint[][] } | null {
  if (islands.length === 0) return null;
  const rings = new Map(islands.map((path) => [path, flattenPath(path, gap / 2)]));
  const outer = flattenPath(outline, gap / 2);
  const clear = new Set(islands);
  const touching: PathPoint[][] = [];
  const reach = [outer];
  for (let at = 0; at < reach.length; at++) {
    for (const path of clear) {
      const ring = rings.get(path) ?? [];
      if (!outlinesComeWithin(ring, reach[at], gap)) continue;
      clear.delete(path);
      touching.push(path);
      reach.push(ring);
    }
  }
  if (touching.length === 0) return null;
  const left = without(
    outer,
    touching.map((path) => rings.get(path) ?? []),
    gap
  );
  if (!left) return null;
  const curves = curved(outline) || touching.some(curved);
  return {
    pieces: left.map((piece) => asPocket(piece.map(fromRing), curves)),
    clear: [...clear],
  };
}
