import { describe, it, expect } from 'vitest';
import type { PathPoint } from '@/shared/types/bin';
import { polylineCrosses } from '@/shared/utils/outlineSegments';
import { flattenPath } from '@/shared/utils/pathGeometryBezier';
import { offsetPath } from './offsetPath';

const corner = (x: number, y: number): PathPoint => ({
  x,
  y,
  handleIn: null,
  handleOut: null,
  symmetric: false,
});

const xy = (path: readonly PathPoint[]) => path.map((p) => [p.x, p.y]);

/** A circle of radius `r` about the origin as four cubics. */
function circle(r: number): PathPoint[] {
  const k = 0.5523 * r;
  return [
    { x: r, y: 0, handleIn: { dx: 0, dy: -k }, handleOut: { dx: 0, dy: k }, symmetric: true },
    { x: 0, y: r, handleIn: { dx: k, dy: 0 }, handleOut: { dx: -k, dy: 0 }, symmetric: true },
    { x: -r, y: 0, handleIn: { dx: 0, dy: k }, handleOut: { dx: 0, dy: -k }, symmetric: true },
    { x: 0, y: -r, handleIn: { dx: -k, dy: 0 }, handleOut: { dx: k, dy: 0 }, symmetric: true },
  ];
}

describe('offsetPath', () => {
  const square = [corner(0, 0), corner(10, 0), corner(10, 10), corner(0, 10)];

  it('moves every edge of a polygon out by the distance, whichever way it winds', () => {
    expect(xy(offsetPath(square, 1))).toEqual([
      [-1, -1],
      [11, -1],
      [11, 11],
      [-1, 11],
    ]);
    const backwards = [...square].reverse();
    expect(xy(offsetPath(backwards, 1))).toEqual([
      [-1, 11],
      [11, 11],
      [11, -1],
      [-1, -1],
    ]);
  });

  it('moves an L’s inside corner out along both its edges', () => {
    const l = [
      corner(0, 0),
      corner(20, 0),
      corner(20, 5),
      corner(5, 5),
      corner(5, 20),
      corner(0, 20),
    ];
    expect(xy(offsetPath(l, 0.5))[3]).toEqual([5.5, 5.5]);
  });

  it('takes out an edge the move turns around, so the outline never folds over', () => {
    // A slot 0.6 mm wide in the top edge: moved out 0.5 mm, its two sides
    // pass each other and its floor would turn around and cross them.
    const slot = [
      corner(0, 0),
      corner(20, 0),
      corner(20, 10),
      corner(10.3, 10),
      corner(10.3, 9.8),
      corner(9.7, 9.8),
      corner(9.7, 10),
      corner(0, 10),
    ];
    const moved = offsetPath(slot, 0.5);
    expect(moved.length).toBe(slot.length - 1);
    expect(polylineCrosses(flattenPath(moved))).toBe(false);
    expect(Math.max(...moved.map((p) => p.y))).toBeCloseTo(10.5, 9);
  });

  it('shrinks for a negative distance', () => {
    expect(xy(offsetPath(square, -2))).toEqual([
      [2, 2],
      [8, 2],
      [8, 8],
      [2, 8],
    ]);
  });

  it('keeps a curve close to its true offset', () => {
    for (const d of [0.5, -0.5, 2]) {
      const radii = flattenPath(offsetPath(circle(10), d), 0.001).map((p) => Math.hypot(p.x, p.y));
      // Within a hundredth of a millimetre for each millimetre moved.
      const within = 0.01 * Math.max(1, Math.abs(d));
      expect(Math.min(...radii)).toBeGreaterThan(10 + d - within);
      expect(Math.max(...radii)).toBeLessThan(10 + d + within);
    }
  });

  it('keeps every handle’s direction and changes its length only as the radius does', () => {
    // A short cubic whose handles reach past each other, as a fit can leave
    // at a sharp turn, beside a nearly straight one.
    const path: PathPoint[] = [
      { ...corner(0, 0), handleOut: { dx: -1.5, dy: 0 } },
      { ...corner(-1.1, 0.2), handleIn: { dx: 1.3, dy: -0.8 } },
      { ...corner(-1.1, 10), handleOut: { dx: 3, dy: 0.01 } },
      { ...corner(10, 10), handleIn: { dx: -3, dy: 0.01 } },
    ];
    const moved = offsetPath(path, 0.3);
    path.forEach((p, i) => {
      for (const key of ['handleIn', 'handleOut'] as const) {
        const before = p[key];
        const after = moved[i][key];
        if (!before || !after) {
          expect(after).toEqual(before);
          continue;
        }
        const ratio = Math.hypot(after.dx, after.dy) / Math.hypot(before.dx, before.dy);
        expect(after.dx * before.dy - after.dy * before.dx).toBeCloseTo(0, 9);
        expect(ratio).toBeGreaterThan(0.9);
        expect(ratio).toBeLessThan(1.1);
      }
    });
    expect(moved[2].handleOut?.dx).toBeCloseTo(3, 2);
  });
});
