import { describe, it, expect } from 'vitest';
import type { OutlinePiece, OutlinePoint } from '@/shared/utils/sweptOutline';
import { trapezoidCorners } from '@/shared/utils/cutoutTrapezoid';
import { polylineContour, roundedRectContour, trapezoidContour } from './cutoutEntryContour';

const near = (a: OutlinePoint, b: OutlinePoint): number => Math.hypot(a.x - b.x, a.y - b.y);

/** Each piece ends where the next starts, and the last where the first starts. */
const closed = (contour: readonly OutlinePiece[]): boolean =>
  contour.every((piece, i) => near(piece.to, contour[(i + 1) % contour.length].from) < 1e-9);

/** No arc turns through vertical, so each piece runs one way along X. */
const oneWayAlongX = (contour: readonly OutlinePiece[]): boolean =>
  contour.every(
    (piece) =>
      piece.via === undefined || (piece.via.x - piece.from.x) * (piece.to.x - piece.via.x) >= -1e-12
  );

/** Twice the area the pieces' ends enclose: positive when counter-clockwise. */
const area2 = (contour: readonly OutlinePiece[]): number =>
  contour.reduce((sum, { from, to }) => sum + from.x * to.y - to.x * from.y, 0);

/** The arcs that follow a straight side: one per rounded corner. */
const arcStarts = (contour: readonly OutlinePiece[]): number =>
  contour.filter(
    (piece, i) =>
      piece.via !== undefined &&
      contour[(i + contour.length - 1) % contour.length].via === undefined
  ).length;

/** The centre of the circle through three points. */
function circumcentre(a: OutlinePoint, b: OutlinePoint, c: OutlinePoint): OutlinePoint {
  const d = 2 * (a.x * (b.y - c.y) + b.x * (c.y - a.y) + c.x * (a.y - b.y));
  const a2 = a.x * a.x + a.y * a.y;
  const b2 = b.x * b.x + b.y * b.y;
  const c2 = c.x * c.x + c.y * c.y;
  return {
    x: (a2 * (b.y - c.y) + b2 * (c.y - a.y) + c2 * (a.y - b.y)) / d,
    y: (a2 * (c.x - b.x) + b2 * (a.x - c.x) + c2 * (b.x - a.x)) / d,
  };
}

describe('polylineContour', () => {
  it('turns a clockwise ring counter-clockwise', () => {
    const contour = polylineContour([
      { x: 0, y: 0 },
      { x: 0, y: 2 },
      { x: 2, y: 2 },
      { x: 2, y: 0 },
    ]);
    expect(closed(contour)).toBe(true);
    expect(area2(contour)).toBeGreaterThan(0);
  });
});

describe('roundedRectContour', () => {
  it('starts a sharp and a rounded rectangle at the same corner', () => {
    expect(roundedRectContour(10, 6, 0)[0].from).toEqual({ x: -5, y: -3 });
    const rounded = roundedRectContour(10, 6, 1);
    expect(rounded[0].from).toEqual({ x: -4, y: -3 });
    expect(rounded[0].via).toBeUndefined();
  });

  it('closes counter-clockwise, with an arc at each corner', () => {
    const contour = roundedRectContour(10, 6, 2);
    expect(closed(contour)).toBe(true);
    expect(area2(contour)).toBeGreaterThan(0);
    expect(arcStarts(contour)).toBe(4);
    expect(oneWayAlongX(contour)).toBe(true);
  });
});

describe('trapezoidContour', () => {
  const source = { shape: 'trapezoid', width: 20, depth: 12, taper: 0.4, cornerRadius: 2 };

  it('leaves each straight side at a tangent into the next fillet', () => {
    const corners = trapezoidCorners(source, 1);
    const contour = corners ? trapezoidContour(corners) : [];
    expect(closed(contour)).toBe(true);
    expect(arcStarts(contour)).toBe(4);
    expect(contour.filter((piece) => piece.via !== undefined).length).toBeGreaterThan(4);
    expect(oneWayAlongX(contour)).toBe(true);
    contour.forEach((piece, i) => {
      const before = contour[(i + contour.length - 1) % contour.length];
      if (piece.via === undefined || before.via !== undefined) return;
      const centre = circumcentre(piece.from, piece.via, piece.to);
      const along = { x: before.to.x - before.from.x, y: before.to.y - before.from.y };
      const out = { x: piece.from.x - centre.x, y: piece.from.y - centre.y };
      expect((along.x * out.x + along.y * out.y) / Math.hypot(along.x, along.y)).toBeCloseTo(0, 9);
    });
  });

  it('keeps a sharp trapezoid straight', () => {
    const corners = trapezoidCorners({ ...source, cornerRadius: 0 }, 1);
    const contour = corners ? trapezoidContour(corners) : [];
    expect(contour).toHaveLength(4);
    expect(contour.every((piece) => piece.via === undefined)).toBe(true);
  });
});
