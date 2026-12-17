import { describe, expect, it } from 'vitest';
import type { ConvexRegion } from '@/shared/utils/convexRegion';
import {
  gapBetween,
  intersectRegions,
  regionArea,
  subtractRegion,
} from '@/shared/utils/convexRegion';

const rect = (x0: number, y0: number, x1: number, y1: number): ConvexRegion => [
  [x0, y0],
  [x1, y0],
  [x1, y1],
  [x0, y1],
];
/** A square standing on its corner, 10 from the middle to each corner. */
const diamond = (x: number, y: number): ConvexRegion => [
  [x, y - 10],
  [x + 10, y],
  [x, y + 10],
  [x - 10, y],
];
const total = (regions: readonly ConvexRegion[]) =>
  regions.reduce((sum, region) => sum + regionArea(region), 0);

describe('gapBetween', () => {
  it('measures square to the side that faces the other outline', () => {
    expect(gapBetween(rect(0, 0, 10, 10), rect(13, 5, 20, 8))).toBeCloseTo(3);
    expect(gapBetween(diamond(0, 0), diamond(12, 12))).toBeCloseTo(
      24 / Math.SQRT2 - 10 * Math.SQRT2
    );
  });

  it('finds a gap that only one of the two has a side along', () => {
    const [square, corner] = [rect(0, 0, 10, 10), diamond(16, 16)];
    expect(gapBetween(square, corner)).toBeCloseTo(Math.SQRT2);
    expect(gapBetween(corner, square)).toBeCloseTo(Math.SQRT2);
  });

  it('is negative where they overlap, also without a corner inside the other', () => {
    expect(gapBetween(rect(0, 0, 10, 10), rect(9, 9, 20, 20))).toBeCloseTo(-1);
    expect(gapBetween(rect(-20, -1, 20, 1), rect(-1, -20, 1, 20))).toBeLessThan(0);
  });
});

describe('intersectRegions', () => {
  it('keeps what both cover', () => {
    expect(regionArea(intersectRegions(diamond(0, 0), rect(0, 0, 30, 30)))).toBeCloseTo(50);
    expect(regionArea(intersectRegions(diamond(0, 0), rect(11, 0, 30, 30)))).toBe(0);
  });
});

describe('subtractRegion', () => {
  it.each<[string, ConvexRegion, ConvexRegion, number]>([
    ['a hole in the middle', rect(-20, -20, 20, 20), diamond(0, 0), 1600 - 200],
    ['a hole over a corner', rect(0, 0, 20, 20), diamond(0, 0), 400 - 50],
    ['a strip right across', rect(-20, -20, 20, 20), rect(-30, -1, 30, 1), 1600 - 80],
    ['a hole over all of it', rect(-1, -1, 1, 1), diamond(0, 0), 0],
  ])('leaves parts that do not overlap: %s', (_title, region, hole, area) => {
    const parts = subtractRegion(region, hole);
    expect(total(parts)).toBeCloseTo(area);
    expect(parts.every((part) => regionArea(intersectRegions(part, hole)) < 1e-6)).toBe(true);
    const shared = parts.flatMap((a, i) => parts.slice(i + 1).map((b) => intersectRegions(a, b)));
    expect(total(shared)).toBeCloseTo(0);
  });

  it('keeps a region whole that the hole only touches', () => {
    const region = rect(0, 0, 10, 10);
    expect(subtractRegion(region, rect(10, 4, 20, 6))).toEqual([region]);
  });
});
