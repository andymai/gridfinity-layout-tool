/**
 * Fills the notches of a zigzag border, so that the texture ends in a straight
 * edge where its squares stand in line along X or Y.
 *
 * The diagonals of a square run along X and Y, so the line through the corners
 * of a row cuts each missing square in half. A half goes in only between two
 * squares that stand, and a quarter only where two straight edges meet. Each new
 * part then shares a side with a square, and no two parts touch at a corner alone.
 */

import type { RegionBounds } from './convexRegion';
import { toSegment, type Point, type ReliefLattice } from './reliefSections';

/** The quarters between the diagonals of a square, named for the side that they lie on. */
export const QUARTER = { ne: 1, nw: 2, sw: 4, se: 8 } as const;
export const ALL_QUARTERS = 15;

/** Edges that a texture stays clear of, as x, y pairs with two points each. */
export interface LooseEdges {
  readonly edges: readonly number[];
  readonly gapMm: number;
}

const { ne, nw, sw, se } = QUARTER;
const HALVES = [ne | se, ne | nw, nw | sw, sw | se] as const;
const EPS = 1e-6;

/** Corners of a half or a quarter, in half diagonals from the middle of its square. */
function partCorners(part: number): readonly Point[] {
  const east = part & (ne | se) ? [[1, 0] as const] : [];
  const west = part & (nw | sw) ? [[-1, 0] as const] : [];
  const north = part & (ne | nw) ? [[0, 1] as const] : [];
  const south = part & (se | sw) ? [[0, -1] as const] : [];
  const corners = [...east, ...north, ...west, ...south];
  return corners.length === 3 ? corners : [[0, 0], ...corners];
}

const turn = ([ax, ay]: Point, [bx, by]: Point, [x, y]: Point): number =>
  (bx - ax) * (y - ay) - (by - ay) * (x - ax);

/** Whether the edge from `a` to `b` comes nearer than `gap` to a triangle. */
function crowdsPart(a: Point, b: Point, corners: readonly Point[], gap: number): boolean {
  const sides = corners.map((from, i) => [from, corners[(i + 1) % corners.length]] as const);
  if (corners.some((corner) => toSegment(corner, a, b) < gap)) return true;
  if (sides.some(([from, to]) => toSegment(a, from, to) < gap || toSegment(b, from, to) < gap))
    return true;
  return sides.some(
    ([from, to]) =>
      turn(a, b, from) * turn(a, b, to) < 0 && turn(from, to, a) * turn(from, to, b) < 0
  );
}

/** The part that would close the notch at a missing square, or 0. */
function notchPart(
  has: (p: number, q: number) => boolean,
  p: number,
  q: number,
  { columns, rows }: ReliefLattice,
  fits: (part: number) => boolean
): number {
  const beside =
    (has(p + 1, q + 1) ? ne : 0) |
    (has(p - 1, q + 1) ? nw : 0) |
    (has(p - 1, q - 1) ? sw : 0) |
    (has(p + 1, q - 1) ? se : 0);
  if (beside === ALL_QUARTERS) return 0;
  const half = HALVES.find((part) => (beside & part) === part && fits(part));
  if (half !== undefined) return half;
  if (beside !== ne && beside !== nw && beside !== sw && beside !== se) return 0;
  const [x, y] = [beside & (ne | se) ? 1 : -1, beside & (ne | nw) ? 1 : -1];
  const alongY = has(p + x, q + 3 * y) || q + 2 * y === 0 || q + 2 * y === rows;
  const alongX = has(p + 3 * x, q + y) || p + 2 * x === 0 || p + 2 * x === columns;
  return alongX && alongY && fits(beside) ? beside : 0;
}

/** The quarters that stand on each lattice point: whole squares, and what squares off the border. */
export function squareOff(
  kept: Uint8Array,
  lattice: ReliefLattice,
  loose: readonly LooseEdges[],
  within?: RegionBounds
): Uint8Array {
  const { left, front, rx, ry, columns, rows } = lattice;
  const at = (p: number, q: number): number => q * (columns + 1) + p;
  const has = (p: number, q: number): boolean =>
    p > 0 && q > 0 && p < columns && q < rows && kept[at(p, q)] === 1;
  const place = (part: number, p: number, q: number): readonly Point[] =>
    partCorners(part).map(([x, y]): Point => [left + (p + x) * rx, front + (q + y) * ry]);

  const near = new Map<number, { edge: readonly [Point, Point]; gapMm: number }[]>();
  for (const { edges, gapMm } of loose) {
    for (let i = 0; i < edges.length; i += 4) {
      const edge = [
        [edges[i], edges[i + 1]],
        [edges[i + 2], edges[i + 3]],
      ] as const;
      const [[ax, ay], [bx, by]] = edge;
      const p0 = Math.max(0, Math.ceil((Math.min(ax, bx) - gapMm - left) / rx - 1));
      const p1 = Math.min(columns, Math.floor((Math.max(ax, bx) + gapMm - left) / rx + 1));
      const q0 = Math.max(0, Math.ceil((Math.min(ay, by) - gapMm - front) / ry - 1));
      const q1 = Math.min(rows, Math.floor((Math.max(ay, by) + gapMm - front) / ry + 1));
      for (let q = q0; q <= q1; q++) {
        for (let p = p0 + ((p0 + q) % 2); p <= p1; p += 2) {
          if (has(p, q)) continue;
          const known = near.get(at(p, q));
          if (known) known.push({ edge, gapMm });
          else near.set(at(p, q), [{ edge, gapMm }]);
        }
      }
    }
  }

  const cells = kept.map((whole) => whole * ALL_QUARTERS);
  for (let q = 0; q <= rows; q++) {
    for (let p = q % 2; p <= columns; p += 2) {
      if (has(p, q)) continue;
      cells[at(p, q)] = notchPart(has, p, q, lattice, (part) => {
        const corners = place(part, p, q);
        const inside =
          !within ||
          corners.every(
            ([x, y]) =>
              x >= within.x0 - EPS &&
              x <= within.x1 + EPS &&
              y >= within.y0 - EPS &&
              y <= within.y1 + EPS
          );
        const crowded = near
          .get(at(p, q))
          ?.some(({ edge, gapMm }) => crowdsPart(edge[0], edge[1], corners, gapMm - EPS));
        return inside && !crowded;
      });
    }
  }
  return cells;
}
