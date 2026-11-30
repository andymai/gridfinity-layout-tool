import { describe, it, expect } from 'vitest';
import type { Cutout } from '@/shared/types/bin';
import { cutoutOutlineRing, ringBounds, trapezoidRing } from './cutoutOutline';

const chisel: Cutout = {
  id: 'c',
  shape: 'trapezoid',
  x: 10,
  y: 20,
  width: 24,
  depth: 50,
  taper: 0.5,
  cutDepth: 5,
  rotation: 0,
  cornerRadius: 0,
  label: '',
  groupId: null,
};

describe('trapezoidRing', () => {
  it('places the outline on the cutout box, narrow end at the top', () => {
    expect(cutoutOutlineRing(chisel)).toEqual([
      [10, 20],
      [34, 20],
      [28, 70],
      [16, 70],
    ]);
  });

  it('turns clockwise about the box centre', () => {
    const ring = cutoutOutlineRing({ ...chisel, rotation: 90 }) ?? [];
    // A quarter turn clockwise lays the narrow end on the right.
    const b = ringBounds(ring);
    expect(b.minX).toBeCloseTo(22 - 25, 9);
    expect(b.maxX).toBeCloseTo(22 + 25, 9);
    expect(b.minY).toBeCloseTo(45 - 12, 9);
    expect(b.maxY).toBeCloseTo(45 + 12, 9);
    const right = ring.filter(([x]) => x > 46);
    expect(right.map(([, y]) => y).sort((p, q) => p - q)).toEqual([
      expect.closeTo(39, 9),
      expect.closeTo(51, 9),
    ]);
  });

  it('grows every edge out by the growth', () => {
    const grown = trapezoidRing(chisel, 1) ?? [];
    const b = ringBounds(grown);
    expect(b.minY).toBeCloseTo(19, 9);
    expect(b.maxY).toBeCloseTo(71, 9);
    expect(b.maxX - b.minX).toBeGreaterThan(26);
  });

  it('has no outline without a size', () => {
    expect(trapezoidRing({ ...chisel, width: 0 })).toBeNull();
  });
});
