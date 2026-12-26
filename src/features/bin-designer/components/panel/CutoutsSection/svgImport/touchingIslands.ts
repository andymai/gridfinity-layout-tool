/**
 * Islands that touch the outline around them, or one that does. Such an island
 * is not a hole in the outline but a notch out of its edge, and it can cut the
 * outline into several pieces.
 *
 * Works in the drawing's own units, before the import scales them to
 * millimetres, so every tolerance is a share of the drawing's size.
 */

import polygonClipping, { type MultiPolygon, type Ring } from 'polygon-clipping';
import { MIN_PATH_POINTS, type PathPoint } from '@/features/bin-designer/types';
import { fitRing } from '@/shared/outlineCleanup';
import { EdgeGrid, outlinesComeWithin, polylineCrosses } from '@/shared/utils/outlineSegments';
import { flattenPath } from '@/shared/utils/pathGeometryBezier';
import { pointInPolygon, polygonArea } from '@/shared/utils/polygon';

interface Pt {
  readonly x: number;
  readonly y: number;
}

/**
 * How far apart two edges drawn as one can lie, as a share of the drawing's
 * size: the rounding of the file, and two flattenings of one curve.
 */
const CONTACT_SHARE = 1e-4;
/** The size a region is fitted with curves at, and how far the fit may stray there. */
const FIT_SIZE = 100;
const FIT_TOLERANCE = 0.02;
/**
 * Points that all the booleans of one path may take in. A path is input from
 * anyone, and each ring can touch every other.
 */
const BOOLEAN_POINTS = 200_000;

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

interface GriddedRing {
  readonly ring: readonly Pt[];
  readonly grid: EdgeGrid;
}

function contactOf(
  v: Pt,
  { ring, grid }: GriddedRing,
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
  const snapped: GriddedRing[] = [];
  for (const points of rings) {
    const ring = points.map((v) => {
      for (const other of snapped) {
        const contact = contactOf(v, other, gap);
        if (contact && 'corner' in contact) return contact.corner;
      }
      return v;
    });
    snapped.push({ ring, grid: new EdgeGrid(ring, gap) });
  }
  return snapped.map((own, r) => {
    const added = new Map<number, { readonly v: Pt; readonly along: number }[]>();
    snapped.forEach((other, o) => {
      if (o === r) return;
      for (const v of other.ring) {
        const contact = contactOf(v, own, gap);
        if (!contact || 'corner' in contact) continue;
        const { edge, along } = contact;
        const onEdge = added.get(edge);
        if (onEdge) onEdge.push({ v, along });
        else added.set(edge, [{ v, along }]);
      }
    });
    return own.ring.flatMap((p, i) => [
      p,
      ...(added.get(i) ?? []).sort((a, b) => a.along - b.along).map(({ v }) => v),
    ]);
  });
}

/**
 * Whether an edge of `a` crosses an edge of `b` with both ends of each well
 * clear of the other. Two rings that only touch, however they were rounded or
 * flattened, always have an end close by.
 */
function clearlyCross(a: GriddedRing, b: GriddedRing, gap: number): boolean {
  const near: number[] = [];
  const side = (p: Pt, from: Pt, to: Pt): number =>
    ((to.x - from.x) * (p.y - from.y) - (to.y - from.y) * (p.x - from.x)) /
    Math.hypot(to.x - from.x, to.y - from.y);
  const apart = (s: number, t: number): boolean =>
    s * t < 0 && Math.min(Math.abs(s), Math.abs(t)) > gap;
  return a.ring.some((p, i) => {
    const q = a.ring[(i + 1) % a.ring.length];
    b.grid.collect(p, q, 0, near);
    return near.some((e) => {
      const c = b.ring[e];
      const d = b.ring[(e + 1) % b.ring.length];
      return apart(side(p, c, d), side(q, c, d)) && apart(side(c, p, q), side(d, p, q));
    });
  });
}

interface NotchedPocket {
  readonly path: PathPoint[];
  readonly holes: PathPoint[][];
  /** The islands of this pocket that stand clear of its edge, which stay islands. */
  readonly clear: number[];
}

const corner = ({ x, y }: Pt): PathPoint => ({
  x,
  y,
  handleIn: null,
  handleOut: null,
  symmetric: false,
});

const crosses = (path: readonly PathPoint[]): boolean =>
  polylineCrosses(flattenPath(path, FIT_TOLERANCE));

/** `ring` as curves, or as its own points where no fit this close keeps from crossing itself. */
function fittedRing(ring: readonly Pt[]): PathPoint[] {
  for (const loopFree of [false, true]) {
    const path = fitRing(ring, {
      tolerance: FIT_TOLERANCE,
      curves: true,
      axisAngle: null,
      window: 1,
      loopFree,
    });
    if (path.length >= MIN_PATH_POINTS && !crosses(path)) return path;
  }
  return ring.map(corner);
}

function asPocket(rings: readonly Pt[][], curves: boolean): Pick<NotchedPocket, 'path' | 'holes'> {
  const [outline] = rings;
  const xs = outline.map((p) => p.x);
  const ys = outline.map((p) => p.y);
  const x0 = Math.min(...xs);
  const y0 = Math.min(...ys);
  const scale = FIT_SIZE / Math.max(Math.max(...xs) - x0, Math.max(...ys) - y0);
  const fitted = (ring: readonly Pt[]): PathPoint[] =>
    fittedRing(ring.map((p) => ({ x: (p.x - x0) * scale, y: (p.y - y0) * scale }))).map((p) => ({
      ...p,
      x: p.x / scale + x0,
      y: p.y / scale + y0,
      handleIn: p.handleIn && { dx: p.handleIn.dx / scale, dy: p.handleIn.dy / scale },
      handleOut: p.handleOut && { dx: p.handleOut.dx / scale, dy: p.handleOut.dy / scale },
    }));
  const [path, ...holes] = rings.map((ring) => (curves ? fitted(ring) : ring.map(corner)));
  return { path, holes };
}

export interface RingContacts {
  /** Whether ring `i`, which touches ring `j`, still lies inside it, and is not the same ring again. */
  readonly liesWithin: (i: number, j: number) => boolean;
  /** What the islands leave of an outline, or null when none of them touches its edge. */
  readonly notch: (outline: number, islands: readonly number[]) => NotchedPocket[] | null;
  /** Whether an answer is missing, so that no answer about these rings is safe to use. */
  readonly gaveUp: () => boolean;
}

/** How the rings of one path meet, each ring laid out and each pair compared once. */
export function ringContacts(paths: readonly (readonly PathPoint[])[], gap: number): RingContacts {
  const laid = new Map<number, GriddedRing & { readonly simple: boolean }>();
  const near = new Map<number, boolean>();
  let pointsLeft = BOOLEAN_POINTS;
  let failed = false;

  const lay = (i: number) => {
    const known = laid.get(i);
    if (known) return known;
    const ring = flattenPath(paths[i], gap / 2);
    const made = { ring, grid: new EdgeGrid(ring, gap), simple: !polylineCrosses(ring) };
    laid.set(i, made);
    return made;
  };

  const comeNear = (i: number, j: number): boolean => {
    const key = Math.min(i, j) * paths.length + Math.max(i, j);
    const known = near.get(key);
    if (known !== undefined) return known;
    const found = outlinesComeWithin(lay(i).ring, lay(j).ring, gap);
    near.set(key, found);
    return found;
  };

  /**
   * Ring `base` less the others, or null. A boolean slows down with every
   * crossing and reads a ring that crosses itself in its own way, so it only
   * gets rings that touch and that have a clear inside.
   */
  const without = (base: number, cutters: readonly number[]): MultiPolygon | null => {
    const rings = [base, ...cutters].map(lay);
    pointsLeft -= rings.reduce((sum, { ring }) => sum + ring.length, 0);
    const fit =
      pointsLeft >= 0 &&
      rings.every(({ simple }) => simple) &&
      !rings.some((a, i) => rings.some((b, j) => j > i && clearlyCross(a, b, gap)));
    if (fit) {
      const [outline, ...islands] = welded(
        rings.map(({ ring }) => ring),
        gap
      ).map((ring) => [toRing(ring)]);
      try {
        return polygonClipping
          .difference(outline, ...islands)
          .filter(([ring]) => !isSliver(fromRing(ring), gap));
      } catch {
        // polygon-clipping throws on edges that it cannot order, and `failed` reports it.
      }
    }
    failed = true;
    return null;
  };

  return {
    liesWithin: (i, j) => {
      if (failed) return false;
      const inner = lay(i);
      const outer = lay(j);
      if (!inner.simple || !outer.simple || clearlyCross(inner, outer, gap)) return false;
      const free = inner.ring.find((v) => contactOf(v, outer, gap) === null);
      if (free && !pointInPolygon(free, outer.ring)) return false;
      const spare = polygonArea(outer.ring) - polygonArea(inner.ring);
      return spare > gap * perimeter(outer.ring) && without(i, [j])?.length === 0;
    },
    notch: (outline, islands) => {
      if (failed) return null;
      const clear = new Set(islands);
      const touching: number[] = [];
      const reach = [outline];
      for (let at = 0; at < reach.length; at++) {
        for (const island of clear) {
          if (!comeNear(island, reach[at])) continue;
          clear.delete(island);
          touching.push(island);
          reach.push(island);
        }
      }
      if (touching.length === 0) return null;
      const left = without(outline, touching);
      if (!left) return null;
      const curves = [outline, ...touching].some((i) => curved(paths[i]));
      return left.map((piece) => {
        const rings = piece.map(fromRing);
        const within = [...clear].filter((i) => pointInPolygon(lay(i).ring[0], rings[0]));
        return { ...asPocket(rings, curves), clear: within };
      });
    },
    gaveUp: () => failed,
  };
}
