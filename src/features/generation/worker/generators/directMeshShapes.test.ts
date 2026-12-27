import { describe, expect, it } from 'vitest';
import {
  circlePoints,
  pointInPolygon,
  roundedRectPoints,
  roundedRectPointsSelective,
} from './directMeshShapes';
import { signedArea } from '@/shared/utils/polygon';

const areaOf = (pts: ReadonlyArray<readonly [number, number]>): number =>
  signedArea(pts.map(([x, y]) => ({ x, y })));

const SEGMENTS = 8;
const QUARTER_CIRCLE_CUT = 1 - Math.PI / 4;

const EXTERIOR = {
  left: 'exterior',
  right: 'exterior',
  front: 'exterior',
  back: 'exterior',
} as const;

describe('roundedRectPoints', () => {
  it('winds one arc per corner counter-clockwise', () => {
    const pts = roundedRectPoints(40, 20, 4, SEGMENTS);
    expect(pts).toHaveLength(4 * (SEGMENTS + 1));
    expect(areaOf(pts)).toBeGreaterThan(40 * 20 - 4 * 4 * 4);
    expect(areaOf(pts)).toBeLessThan(40 * 20 - 4 * 4 * 4 * QUARTER_CIRCLE_CUT);
  });

  it('gives four corners when there is no radius', () => {
    expect(roundedRectPoints(40, 20, 0, SEGMENTS)).toEqual([
      [-20, -10],
      [20, -10],
      [20, 10],
      [-20, 10],
    ]);
  });

  it('holds a radius over half the width inside the rectangle', () => {
    for (const [x, y] of roundedRectPoints(40, 20, 50, SEGMENTS)) {
      expect(Math.abs(x)).toBeLessThanOrEqual(20);
      expect(Math.abs(y)).toBeLessThanOrEqual(10);
    }
  });
});

describe('roundedRectPointsSelective', () => {
  it('rounds every corner when every edge is exterior', () => {
    const all = roundedRectPoints(40, 20, 4, SEGMENTS);
    expect(roundedRectPointsSelective(40, 20, 4, SEGMENTS, EXTERIOR)).toEqual(all);
    expect(roundedRectPointsSelective(40, 20, 4, SEGMENTS)).toEqual(all);
  });

  it('squares only the corners on a join edge', () => {
    const pts = roundedRectPointsSelective(40, 20, 4, SEGMENTS, { ...EXTERIOR, right: 'join' });
    expect(pts).toHaveLength(2 * (SEGMENTS + 1) + 2);
    expect(pts).toContainEqual([20, -10]);
    expect(pts).toContainEqual([20, 10]);
    expect(pts).not.toContainEqual([-20, -10]);
    expect(pts).not.toContainEqual([-20, 10]);
    expect(areaOf(pts)).toBeGreaterThan(0);
  });
});

describe('circlePoints', () => {
  it('spaces the points counter-clockwise on the radius', () => {
    const pts = circlePoints(3, 12);
    expect(pts).toHaveLength(12);
    for (const [x, y] of pts) expect(Math.hypot(x, y)).toBeCloseTo(3, 9);
    expect(areaOf(pts)).toBeGreaterThan(0);
  });
});

describe('pointInPolygon', () => {
  const NOTCHED = [
    [0, 0],
    [30, 0],
    [30, 10],
    [10, 10],
    [10, 30],
    [0, 30],
  ] as const;

  it('separates the arms of a notched outline from its notch', () => {
    expect(pointInPolygon(25, 5, NOTCHED, 0, 0)).toBe(true);
    expect(pointInPolygon(5, 25, NOTCHED, 0, 0)).toBe(true);
    expect(pointInPolygon(20, 20, NOTCHED, 0, 0)).toBe(false);
  });

  it('flips across each edge of the notch', () => {
    expect(pointInPolygon(20, 9.999, NOTCHED, 0, 0)).toBe(true);
    expect(pointInPolygon(20, 10.001, NOTCHED, 0, 0)).toBe(false);
    expect(pointInPolygon(9.999, 20, NOTCHED, 0, 0)).toBe(true);
    expect(pointInPolygon(10.001, 20, NOTCHED, 0, 0)).toBe(false);
  });

  it('follows a slanted edge', () => {
    const triangle = [
      [0, 10],
      [20, 10],
      [0, 30],
    ] as const;
    expect(pointInPolygon(9.999, 20, triangle, 0, 0)).toBe(true);
    expect(pointInPolygon(10.001, 20, triangle, 0, 0)).toBe(false);
  });

  it('moves the outline by the offset, not the point', () => {
    expect(pointInPolygon(105, 55, NOTCHED, 100, 50)).toBe(true);
    expect(pointInPolygon(5, 5, NOTCHED, 100, 50)).toBe(false);
  });
});
