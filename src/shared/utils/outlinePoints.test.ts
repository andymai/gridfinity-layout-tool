import { describe, expect, it } from 'vitest';
import { isErr, isOk } from '@/core/result';
import type { DrawerOutline } from '@/core/types';
import { outlineSignedArea } from './drawerOutlineGeometry';
import { OUTLINE_POINTS_MAX, outlineFromPoints, pointsOfOutline } from './outlinePoints';
import type { OutlinePointSpec } from './outlinePoints';

const drawn = (points: readonly OutlinePointSpec[]): DrawerOutline => {
  const result = outlineFromPoints(points);
  if (!isOk(result)) throw new Error(result.error);
  return result.value;
};
const refused = (points: readonly OutlinePointSpec[]): string => {
  const result = outlineFromPoints(points);
  if (!isErr(result)) throw new Error('expected a refusal');
  return result.error;
};

const square = [
  { x: 0, y: 0 },
  { x: 200, y: 0 },
  { x: 200, y: 100 },
  { x: 0, y: 100 },
];

describe('outlineFromPoints', () => {
  it('rounds a corner with the area that a quarter circle takes off', () => {
    const area = outlineSignedArea(
      drawn(square.map((p, i) => (i === 2 ? { ...p, radius: 40 } : p)))
    );
    expect(area).toBeCloseTo(20_000 - (1 - Math.PI / 4) * 40 * 40, -1);
  });

  it('bows an edge out or in through the point, in either direction around the drawer', () => {
    const half = (Math.PI * 50 * 50) / 2;
    const out = square.map((p, i) => (i === 1 ? { ...p, through: { x: 250, y: 50 } } : p));
    const into = square.map((p, i) => (i === 1 ? { ...p, through: { x: 150, y: 50 } } : p));
    expect(outlineSignedArea(drawn(out))).toBeCloseTo(20_000 + half, -1);
    expect(outlineSignedArea(drawn(into))).toBeCloseTo(20_000 - half, -1);
    const clockwise = [
      square[3],
      { ...square[2], through: { x: 250, y: 50 } },
      square[1],
      square[0],
    ];
    expect(outlineSignedArea(drawn(clockwise))).toBeCloseTo(20_000 + half, -1);
  });

  it('refuses a radius that its edges cannot hold, with the largest one, which works', () => {
    const withRadius = (radius: number) => square.map((p, i) => (i === 2 ? { ...p, radius } : p));
    expect(refused(withRadius(80))).toContain('at most 49 mm');
    expect(isOk(outlineFromPoints(withRadius(49)))).toBe(true);
  });

  it('refuses an arc past half a circle and a radius beside an arc', () => {
    const past = square.map((p, i) => (i === 1 ? { ...p, through: { x: 290, y: 50 } } : p));
    expect(refused(past)).toContain('more than half a circle');
    const beside = square.map((p, i) =>
      i === 1 ? { ...p, through: { x: 210, y: 50 } } : i === 2 ? { ...p, radius: 10 } : p
    );
    expect(refused(beside)).toContain('straight edge on both sides');
  });
});

describe('a through point that names no arc up to half a circle', () => {
  const edge = (through: { x: number; y: number }): OutlinePointSpec[] =>
    square.map((p, i) => (i === 1 ? { ...p, through } : p));

  it('refuses a long arc whose point is close to a corner', () => {
    expect(refused(edge({ x: 200.01, y: 100.01 }))).toContain('more than half a circle');
  });

  it('refuses a point that a half circle on a long edge misses by some mm', () => {
    const room = (y: number): OutlinePointSpec[] => [
      { x: 0, y: 0 },
      { x: 2000, y: 0 },
      { x: 2000, y: 1050, through: { x: 1000, y } },
      { x: 0, y: 1050 },
    ];
    expect(refused(room(41))).toContain('more than half a circle');
    expect(isOk(outlineFromPoints(room(49.7)))).toBe(true);
  });

  it('takes a half circle in rounded mm', () => {
    expect(drawn(edge({ x: 249.99, y: 50.3 })).vertices).toHaveLength(4);
  });

  it('refuses a point in line with the edge but past it, and takes one on the edge', () => {
    expect(refused(edge({ x: 200, y: 150 }))).toContain('not between them');
    expect(outlineSignedArea(drawn(edge({ x: 200, y: 50 })))).toBeCloseTo(20_000, 3);
  });
});

describe('pointsOfOutline', () => {
  it('reads a corner rounder than a point takes as an arc, which draws the same shape', () => {
    const [r, k] = [60, Math.tan(Math.PI / 8)];
    const imported: DrawerOutline = {
      vertices: [
        { x: 0, y: 0 },
        { x: 200, y: 0 },
        { x: 200, y: 100 - r, bulge: k },
        { x: 200 - r, y: 100 },
        { x: 0, y: 100 },
      ],
    };
    const points = pointsOfOutline(imported) ?? [];
    expect(points.some(({ through }) => through !== undefined)).toBe(true);
    expect(points.every(({ radius }) => radius === undefined)).toBe(true);
    expect(outlineSignedArea(drawn(points))).toBeCloseTo(outlineSignedArea(imported), 0);
  });

  it('gives points that draw again when each corner is as round as the shape editor allows', () => {
    const largest = drawn(square.map((p) => ({ ...p, radius: 49 })));
    const points = pointsOfOutline(largest) ?? [];
    expect(outlineSignedArea(drawn(points))).toBeCloseTo(outlineSignedArea(largest), 0);
  });

  it('keeps the ends of an arc that is only about tangent to its edges', () => {
    const vertices = [
      { x: 0, y: 0 },
      { x: 120, y: 0, bulge: 0.414214 },
      { x: 220, y: 99 },
      { x: 220, y: 300 },
      { x: 0, y: 300 },
    ];
    for (let shift = 0; shift < vertices.length; shift += 1) {
      const turned = [...vertices.slice(shift), ...vertices.slice(0, shift)];
      const points = pointsOfOutline({ vertices: turned }) ?? [];
      expect(new Set(points.map(({ x, y }) => `${x},${y}`))).toEqual(
        new Set(turned.map(({ x, y }) => `${x},${y}`))
      );
      expect(points).toHaveLength(turned.length);
      expect(points.every(({ radius }) => radius === undefined)).toBe(true);
    }
  });

  it('reads a round corner from any start of the loop', () => {
    const { vertices } = drawn(square.map((p, i) => (i === 2 ? { ...p, radius: 40 } : p)));
    for (let shift = 0; shift < vertices.length; shift += 1) {
      const turned = [...vertices.slice(shift), ...vertices.slice(0, shift)];
      expect(pointsOfOutline({ vertices: turned })).toHaveLength(4);
      expect(pointsOfOutline({ vertices: turned })).toContainEqual({ x: 200, y: 100, radius: 40 });
    }
  });

  it('gives points that draw the same shape again', () => {
    const points = square.map((p, i) =>
      i === 0 ? { ...p, radius: 20 } : i === 1 ? { ...p, through: { x: 215, y: 50 } } : p
    );
    const outline = drawn(points);
    const read = pointsOfOutline(outline);
    expect(read).toEqual(points);
    expect(outlineSignedArea(drawn(read ?? []))).toBeCloseTo(outlineSignedArea(outline), 0);
  });

  it('gives nothing for a shape with more corners than a read carries', () => {
    const sides = OUTLINE_POINTS_MAX + 1;
    const vertices = Array.from({ length: sides }, (_, i) => ({
      x: 200 + 100 * Math.cos((2 * Math.PI * i) / sides),
      y: 200 + 100 * Math.sin((2 * Math.PI * i) / sides),
    }));
    expect(pointsOfOutline({ vertices })).toBeNull();
  });
});
