import { describe, expect, it } from 'vitest';
import { pointInPolygon, polygonArea, signedArea } from './polygon';

// An L: a 4 × 4 square without its upper right 2 × 2 corner.
const L = [
  { x: 0, y: 0 },
  { x: 4, y: 0 },
  { x: 4, y: 2 },
  { x: 2, y: 2 },
  { x: 2, y: 4 },
  { x: 0, y: 4 },
];

describe('signedArea', () => {
  it('is positive counter-clockwise and negative clockwise', () => {
    expect(signedArea(L)).toBe(12);
    expect(signedArea([...L].reverse())).toBe(-12);
  });

  it('does not depend on where the ring lies', () => {
    expect(signedArea(L.map((p) => ({ x: p.x - 100, y: p.y + 50 })))).toBe(12);
  });

  it('is zero for a ring with no inside', () => {
    expect(signedArea([])).toBe(0);
    expect(signedArea(L.slice(0, 2))).toBe(0);
  });
});

describe('polygonArea', () => {
  it('has no sign', () => {
    expect(polygonArea(L)).toBe(12);
    expect(polygonArea([...L].reverse())).toBe(12);
  });
});

describe('pointInPolygon', () => {
  it('tells the inside from the notch and the outside', () => {
    expect(pointInPolygon({ x: 1, y: 3 }, L)).toBe(true);
    expect(pointInPolygon({ x: 3, y: 1 }, L)).toBe(true);
    expect(pointInPolygon({ x: 3, y: 3 }, L)).toBe(false);
    expect(pointInPolygon({ x: -1, y: 1 }, L)).toBe(false);
  });

  it('takes a ring in either direction', () => {
    const reversed = [...L].reverse();
    expect(pointInPolygon({ x: 1, y: 3 }, reversed)).toBe(true);
    expect(pointInPolygon({ x: 3, y: 3 }, reversed)).toBe(false);
  });
});
