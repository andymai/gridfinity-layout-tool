/**
 * Where a raised texture stands: pyramids or bars on a lattice of squares that
 * stand on a corner. `reliefSolid` makes the solid.
 *
 * The lattice stretches a little, so that a whole number of squares fits
 * between the edges of its region. A square stays only when all of it is clear
 * of the edges and the obstacles. Straight edges add exact halves and quarters
 * of a square, so nothing is clipped to a sliver.
 *
 * Lattice frame: whole numbers `p` along X and `q` along Y count half diagonals
 * from the corner of the region. A square has its middle where `p + q` is even,
 * and its four corners one step away along each axis.
 */

import { applySection, type ReliefSection } from './reliefSections';
import { ALL_QUARTERS, QUARTER, squareOff, type LooseEdges } from './reliefQuarters';
import type { TexturePattern } from '@/shared/types/bin';
import { boundsOf, type ConvexRegion, type PlanPoint, type RegionBounds } from './convexRegion';

export type ReliefObstacle =
  | ({ readonly kind: 'rect' } & RegionBounds)
  | { readonly kind: 'ring'; readonly points: readonly PlanPoint[] };

export interface ReliefSpec {
  readonly outline: ConvexRegion;
  readonly obstacles: readonly ReliefObstacle[];
  readonly pattern: TexturePattern;
  readonly sections?: readonly ReliefSection[];
  /** Squares that a patch needs, or it stays off. A few alone look like a fault in the print. */
  readonly leastPatch?: number;
  /** Side of one square before the lattice is fitted to the region (mm). */
  readonly sizeMm: number;
  /** Smooth border along the outline and round each obstacle (mm). */
  readonly gapMm: number;
  /** Fills the notches of the zigzag border where it runs along X or Y. */
  readonly straightEdges?: boolean;
  /** Keeps only the squares that lie inside, for one piece of a split bin. */
  readonly within?: RegionBounds;
}

/** `length` squares in a row toward +X +Y, from the one with its middle at (`p`, `q`). */
export interface ReliefRun {
  readonly p: number;
  readonly q: number;
  readonly length: number;
  /** Quarters of the first and the last square. All of them, unless a straight edge cuts it. */
  readonly first: number;
  readonly last: number;
}

export interface ReliefPlan {
  readonly pattern: TexturePattern;
  readonly x0: number;
  readonly y0: number;
  /** Half diagonals of one square after the fit (mm). */
  readonly rx: number;
  readonly ry: number;
  readonly runs: readonly ReliefRun[];
  /** Which quarters of the square with its middle at (`p`, `q`) carry the texture. */
  readonly quarters: (p: number, q: number) => number;
}

/** A region narrower than this share of one square holds no texture. */
const LEAST_FIT = 0.75;
const EPS = 1e-6;

function squaresAcross(span: number, diagonal: number): number {
  if (span < diagonal * LEAST_FIT) return 0;
  return Math.max(1, Math.round(span / diagonal));
}

/** Distance from (0, 0) to a segment, in the measure where a square is a ball of size 1. */
function segmentReach([ax, ay]: PlanPoint, [bx, by]: PlanPoint): number {
  const at = (t: number): number => Math.abs(ax + (bx - ax) * t) + Math.abs(ay + (by - ay) * t);
  let least = Math.min(at(0), at(1));
  for (const t of [ax / (ax - bx), ay / (ay - by)]) {
    if (t > 0 && t < 1) least = Math.min(least, at(t));
  }
  return least;
}

function ringHolds(ring: readonly PlanPoint[], x: number, y: number): boolean {
  let inside = false;
  ring.forEach(([bx, by], i) => {
    const [ax, ay] = ring[(i + ring.length - 1) % ring.length];
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
  });
  return inside;
}

function blocks(
  obstacle: ReliefObstacle,
  x: number,
  y: number,
  rx: number,
  ry: number,
  gap: number
): boolean {
  if (obstacle.kind === 'rect') {
    const dx = Math.max(obstacle.x0 - gap - x, x - obstacle.x1 - gap, 0);
    const dy = Math.max(obstacle.y0 - gap - y, y - obstacle.y1 - gap, 0);
    return dx / rx + dy / ry < 1 - EPS;
  }
  const { points } = obstacle;
  if (ringHolds(points, x, y)) return true;
  const reach = 1 + gap * Math.hypot(1 / rx, 1 / ry);
  const local = points.map(([px, py]): PlanPoint => [(px - x) / rx, (py - y) / ry]);
  return local.some(
    (to, i) => segmentReach(local[(i + local.length - 1) % local.length], to) < reach - EPS
  );
}

/**
 * Two squares that touch only at a corner would share one upright edge between
 * four faces, which no slicer accepts. The one with fewer neighbours goes.
 */
function dropCornerContacts(kept: Uint8Array, columns: number, rows: number): void {
  const at = (p: number, q: number): number => q * (columns + 1) + p;
  const has = (p: number, q: number): boolean =>
    p > 0 && q > 0 && p < columns && q < rows && kept[at(p, q)] === 1;
  const neighbours = (p: number, q: number): number =>
    [has(p - 1, q - 1), has(p + 1, q - 1), has(p - 1, q + 1), has(p + 1, q + 1)].filter(Boolean)
      .length;
  let changed = true;
  while (changed) {
    changed = false;
    for (let q = 0; q <= rows; q++) {
      for (let p = (q + 1) % 2; p <= columns; p += 2) {
        const [east, west, north, south] = [
          has(p + 1, q),
          has(p - 1, q),
          has(p, q + 1),
          has(p, q - 1),
        ];
        const across = east && west && !north && !south;
        const along = north && south && !east && !west;
        if (!across && !along) continue;
        const [first, second] = across
          ? ([
              [p - 1, q],
              [p + 1, q],
            ] as const)
          : ([
              [p, q - 1],
              [p, q + 1],
            ] as const);
        const goes = neighbours(...first) < neighbours(...second) ? first : second;
        kept[at(...goes)] = 0;
        changed = true;
      }
    }
  }
}

function dropSmallPatches(kept: Uint8Array, columns: number, least: number): void {
  const seen = new Uint8Array(kept.length);
  for (let start = 0; start < kept.length; start++) {
    if (kept[start] === 0 || seen[start] === 1) continue;
    seen[start] = 1;
    const patch = [start];
    // Squares share an edge along the diagonals of the lattice, and its rim stays empty.
    for (const i of patch) {
      for (const next of [i - columns - 2, i - columns, i + columns, i + columns + 2]) {
        if (kept[next] !== 1 || seen[next] === 1) continue;
        seen[next] = 1;
        patch.push(next);
      }
    }
    if (patch.length < least) for (const i of patch) kept[i] = 0;
  }
}

/** Every edge that the texture keeps clear of, for the parts that fill a straight border. */
function looseEdges({
  outline,
  obstacles,
  sections = [],
  gapMm,
}: ReliefSpec): readonly LooseEdges[] {
  const rings = [
    outline,
    ...obstacles.map((obstacle) =>
      obstacle.kind === 'ring'
        ? obstacle.points
        : ([
            [obstacle.x0, obstacle.y0],
            [obstacle.x1, obstacle.y0],
            [obstacle.x1, obstacle.y1],
            [obstacle.x0, obstacle.y1],
          ] as const)
    ),
  ];
  const edges = rings.flatMap((ring) =>
    ring.flatMap(([x, y], i) => {
      const [nextX, nextY] = ring[(i + 1) % ring.length];
      return [x, y, nextX, nextY];
    })
  );
  return [{ edges, gapMm }, ...sections];
}

/** Where the texture stands in one region, or null when no square fits. */
export function planRelief(spec: ReliefSpec): ReliefPlan | null {
  const { outline, obstacles, sections = [], pattern, sizeMm, gapMm, within } = spec;
  const { x0, x1, y0, y1 } = boundsOf(outline);
  const spanX = x1 - x0 - 2 * gapMm;
  const spanY = y1 - y0 - 2 * gapMm;
  const columns = 2 * squaresAcross(spanX, sizeMm * Math.SQRT2);
  const rows = 2 * squaresAcross(spanY, sizeMm * Math.SQRT2);
  if (columns === 0 || rows === 0) return null;

  const left = x0 + gapMm;
  const front = y0 + gapMm;
  const rx = spanX / columns;
  const ry = spanY / rows;
  const kept = new Uint8Array((columns + 1) * (rows + 1));
  const at = (p: number, q: number): number => q * (columns + 1) + p;

  const sides = outline.map(([ax, ay], i) => {
    const [bx, by] = outline[(i + 1) % outline.length];
    const length = Math.hypot(bx - ax, by - ay);
    const [nx, ny] = [-(by - ay) / length, (bx - ax) / length];
    const reach = gapMm + Math.max(Math.abs(nx) * rx, Math.abs(ny) * ry);
    return { nx, ny, least: nx * ax + ny * ay + reach - EPS };
  });
  for (let q = 1; q < rows; q++) {
    for (let p = 2 - (q % 2); p < columns; p += 2) {
      const [x, y] = [left + p * rx, front + q * ry];
      const inside =
        sides.every(({ nx, ny, least }) => nx * x + ny * y >= least) &&
        (!within ||
          (x - rx >= within.x0 &&
            x + rx <= within.x1 &&
            y - ry >= within.y0 &&
            y + ry <= within.y1));
      if (inside) kept[at(p, q)] = 1;
    }
  }
  for (const obstacle of obstacles) {
    const box = obstacle.kind === 'rect' ? obstacle : boundsOf(obstacle.points);
    const reachX = gapMm + 2 * rx;
    const reachY = gapMm + 2 * ry;
    const p0 = Math.max(1, Math.floor((box.x0 - reachX - left) / rx));
    const p1 = Math.min(columns - 1, Math.ceil((box.x1 + reachX - left) / rx));
    const q0 = Math.max(1, Math.floor((box.y0 - reachY - front) / ry));
    const q1 = Math.min(rows - 1, Math.ceil((box.y1 + reachY - front) / ry));
    for (let q = q0; q <= q1; q++) {
      for (let p = p0; p <= p1; p++) {
        if (kept[at(p, q)] === 0) continue;
        if (blocks(obstacle, left + p * rx, front + q * ry, rx, ry, gapMm)) kept[at(p, q)] = 0;
      }
    }
  }
  for (const section of sections) {
    applySection(kept, { left, front, rx, ry, columns, rows }, section);
  }
  dropCornerContacts(kept, columns, rows);
  if (spec.leastPatch !== undefined) dropSmallPatches(kept, columns, spec.leastPatch);

  const cells = spec.straightEdges
    ? squareOff(kept, { left, front, rx, ry, columns, rows }, looseEdges(spec), within)
    : kept.map((whole) => whole * ALL_QUARTERS);
  const quarters = (p: number, q: number): number =>
    p < 0 || q < 0 || p > columns || q > rows ? 0 : cells[at(p, q)];
  const joins = (p: number, q: number): boolean =>
    (quarters(p, q) & QUARTER.ne) !== 0 && (quarters(p + 1, q + 1) & QUARTER.sw) !== 0;
  const runs: ReliefRun[] = [];
  for (let q = 0; q <= rows; q++) {
    for (let p = q % 2; p <= columns; p += 2) {
      const first = quarters(p, q);
      if (first === 0) continue;
      if (pattern === 'diamond') {
        runs.push({ p, q, length: 1, first, last: first });
        continue;
      }
      if (joins(p - 1, q - 1)) continue;
      let length = 1;
      while (joins(p + length - 1, q + length - 1)) length++;
      runs.push({ p, q, length, first, last: quarters(p + length - 1, q + length - 1) });
    }
  }
  return runs.length > 0 ? { pattern, x0: left, y0: front, rx, ry, runs, quarters } : null;
}
