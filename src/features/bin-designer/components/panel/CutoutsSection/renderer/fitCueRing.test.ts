import { describe, expect, it } from 'vitest';
import type { Cutout, PathPoint } from '@/features/bin-designer/types';
import type { OutlineRing } from '@/shared/utils/cutoutOutline';
import { cutoutToPolygon } from '../booleanGeometry';
import { fitCueRing } from './fitCueRing';

const CENTER = { x: 20, y: 25 };

const cutout = (overrides: Partial<Cutout> = {}): Cutout => ({
  id: 'c',
  shape: 'rectangle',
  x: 10,
  y: 10,
  width: 20,
  depth: 30,
  cutDepth: 5,
  rotation: 0,
  cornerRadius: 0,
  label: '',
  groupId: null,
  ...overrides,
});

const corner = (x: number, y: number): PathPoint => ({
  x,
  y,
  handleIn: null,
  handleOut: null,
  symmetric: false,
});

function nominalRing(c: Cutout): OutlineRing {
  const ring = cutoutToPolygon(c)?.[0];
  if (!ring) throw new Error('the cutout has no outline');
  return ring;
}

function ringOf(...args: Parameters<typeof fitCueRing>): OutlineRing {
  const ring = fitCueRing(...args);
  if (!ring) throw new Error('the cue has no outline');
  return ring;
}

function bounds(ring: OutlineRing) {
  const xs = ring.map(([x]) => x);
  const ys = ring.map(([, y]) => y);
  return {
    minX: Math.min(...xs),
    maxX: Math.max(...xs),
    minY: Math.min(...ys),
    maxY: Math.max(...ys),
  };
}

function expectScaled(ring: OutlineRing, from: OutlineRing, scaleX: number, scaleY: number): void {
  expect(ring).toHaveLength(from.length);
  ring.forEach(([x, y], i) => {
    expect(x - CENTER.x).toBeCloseTo((from[i][0] - CENTER.x) * scaleX, 9);
    expect(y - CENTER.y).toBeCloseTo((from[i][1] - CENTER.y) * scaleY, 9);
  });
}

function edgeDistances(ring: OutlineRing): number[] {
  return ring.map(([ax, ay], i) => {
    const [bx, by] = ring[(i + 1) % ring.length];
    const cross = (bx - ax) * (CENTER.y - ay) - (by - ay) * (CENTER.x - ax);
    return Math.abs(cross) / Math.hypot(bx - ax, by - ay);
  });
}

describe('fitCueRing', () => {
  it('adds the clearance one time to the width and to the depth, about the center', () => {
    expect(bounds(ringOf(cutout({ clearance: 0.5 }), 'clearance'))).toEqual({
      minX: 9.75,
      maxX: 30.25,
      minY: 9.75,
      maxY: 40.25,
    });
  });

  it('adds the chamfer width on each side', () => {
    expect(bounds(ringOf(cutout({ chamferWidth: 1 }), 'chamfer'))).toEqual({
      minX: 9,
      maxX: 31,
      minY: 9,
      maxY: 41,
    });
  });

  it('grows only by the field that the cue names', () => {
    const both = cutout({ clearance: 0.5, chamferWidth: 1 });
    expect(bounds(ringOf(both, 'clearance')).maxX).toBe(30.25);
    expect(bounds(ringOf(both, 'chamfer')).maxX).toBe(31);
  });

  it('keeps the proportions of a polygon for the clearance, not for the chamfer', () => {
    const hexagon = cutout({ shape: 'polygon', sides: 6, clearance: 3, chamferWidth: 1.5 });
    const nominal = nominalRing(hexagon);
    expectScaled(ringOf(hexagon, 'clearance'), nominal, 1.1, 1.1);
    expectScaled(ringOf(hexagon, 'chamfer'), nominal, 23 / 20, 33 / 30);
  });

  it('moves each edge of a trapezoid out by half the expansion', () => {
    const trapezoid = cutout({ shape: 'trapezoid', taper: 0.4, clearance: 0.5, chamferWidth: 1 });
    const nominal = edgeDistances(nominalRing(trapezoid));
    expect(nominal).toHaveLength(4);
    edgeDistances(ringOf(trapezoid, 'clearance')).forEach((distance, i) => {
      expect(distance - nominal[i]).toBeCloseTo(0.25, 9);
    });
    edgeDistances(ringOf(trapezoid, 'chamfer')).forEach((distance, i) => {
      expect(distance - nominal[i]).toBeCloseTo(1, 9);
    });
  });

  it('has no ring when the field adds nothing', () => {
    expect(fitCueRing(cutout(), 'clearance')).toBeNull();
    expect(fitCueRing(cutout(), 'chamfer')).toBeNull();
    expect(fitCueRing(cutout({ clearance: 0, chamferWidth: 1 }), 'clearance')).toBeNull();
    expect(fitCueRing(cutout({ clearance: 0.5, chamferWidth: 0 }), 'chamfer')).toBeNull();
  });

  it('has no ring for a path', () => {
    const path = cutout({
      shape: 'path',
      clearance: 0.5,
      path: [corner(10, 10), corner(30, 10), corner(20, 40)],
    });
    expect(cutoutToPolygon(path)).not.toBeNull();
    expect(fitCueRing(path, 'clearance')).toBeNull();
  });
});
