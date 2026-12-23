import { describe, expect, it } from 'vitest';
import type { OutlineVertex } from '@/core/types';
import { arcGeometry } from './drawerOutlineGeometry';
import { bulgeThroughPoint, isClockwise, reverseWinding } from './outlineLoop';

const U = 42;
const W = 6 * U;
const D = 4 * U;

const rectangleSketch = (width: number, depth: number): OutlineVertex[] => [
  { x: 0, y: 0 },
  { x: width, y: 0 },
  { x: width, y: depth },
  { x: 0, y: depth },
];

describe('winding', () => {
  it('reads the rectangle sketch as counter-clockwise', () => {
    expect(isClockwise(rectangleSketch(W, D))).toBe(false);
  });

  it('detects a clockwise loop', () => {
    expect(isClockwise([...rectangleSketch(W, D)].reverse())).toBe(true);
  });

  // A bulge belongs to the segment leaving its vertex, so reversing has to hand
  // it to that segment's new owner and flip its sign. Without both, an outward
  // bow becomes an inward bite the moment the loop is drawn the other way.
  it('keeps an arc on the same side of the perimeter when reversed', () => {
    const drawn = [
      { x: 0, y: 0 },
      { x: W, y: 0 },
      { x: W, y: D, bulge: 0.4 },
      { x: 0, y: D },
    ];
    const flipped = reverseWinding(drawn);
    const area = (vs: typeof drawn): number =>
      Math.abs(
        vs.reduce((acc, v, i) => {
          const n = vs[(i + 1) % vs.length];
          return acc + (v.x * n.y - n.x * v.y) / 2;
        }, 0)
      );
    // Same chord polygon either way; the bulge moved and negated.
    expect(area(flipped)).toBeCloseTo(area(drawn), 6);
    const bowed = flipped.filter((v) => v.bulge !== undefined);
    expect(bowed).toHaveLength(1);
    expect(bowed[0].bulge).toBeCloseTo(-0.4, 9);
  });
});

describe('bulgeThroughPoint', () => {
  const verts = rectangleSketch(W, D);

  it('is zero on the chord', () => {
    expect(bulgeThroughPoint(verts, 0, W / 2, 0)).toBeCloseTo(0, 9);
  });

  it('bows away from the interior for a point outside the loop', () => {
    // Segment 0 runs left to right along y=0; the interior is above it.
    expect(bulgeThroughPoint(verts, 0, W / 2, -10)).toBeGreaterThan(0);
    expect(bulgeThroughPoint(verts, 0, W / 2, 10)).toBeLessThan(0);
  });

  // The whole point of the handle: the curve must land under the cursor. An
  // offset-only formula ignores where along the chord the pointer sits, so a
  // sideways drag produced a curve that missed it.
  it('produces an arc that passes through the dragged point', () => {
    for (const p of [
      { x: W / 2, y: -20 },
      { x: W / 4, y: -30 },
      { x: (3 * W) / 4, y: 25 },
    ]) {
      const bulge = bulgeThroughPoint(verts, 0, p.x, p.y);
      const arc = arcGeometry(verts[0], verts[1], bulge);
      expect(arc).not.toBeNull();
      if (arc === null) continue;
      // On the circle: distance from the centre equals the radius.
      expect(Math.hypot(p.x - arc.cx, p.y - arc.cy)).toBeCloseTo(arc.r, 6);
    }
  });

  it('stays zero for a point on the chord', () => {
    expect(bulgeThroughPoint(verts, 0, W / 4, 0)).toBe(0);
  });

  it('caps at a half circle', () => {
    expect(bulgeThroughPoint(verts, 0, W / 2, -10_000)).toBe(1);
    expect(bulgeThroughPoint(verts, 0, W / 2, 10_000)).toBe(-1);
  });
});
