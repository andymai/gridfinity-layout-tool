import { describe, expect, it } from 'vitest';
import polygonClipping, { type Polygon, type Ring } from 'polygon-clipping';
import { ringBounds, type OutlineRing } from '@/shared/utils/cutoutOutline';
import { hexKeyOutline, type HexKeyDims } from './hexKeyOutline';

// ISO 2936 5 mm, standard series.
const key5: HexKeyDims = {
  acrossFlatsMm: 5,
  acrossCornersMm: 5.67,
  longArmMm: 85,
  shortArmMm: 33,
};

function area(ring: readonly [number, number][]): number {
  let sum = 0;
  for (let i = 0; i < ring.length; i++) {
    const [x1, y1] = ring[i];
    const [x2, y2] = ring[(i + 1) % ring.length];
    sum += x1 * y2 - x2 * y1;
  }
  return sum / 2;
}

const closed = (ring: OutlineRing): Ring => [...ring, ring[0]];

/**
 * A bent bar, drawn apart from the outline under test: `width` across the
 * arms as it lies, the inside of the bend at `bend` radius.
 */
function bentKey(dims: HexKeyDims, width: number, bend: number): [Polygon, Polygon, Polygon] {
  const c = bend + width;
  const band: Ring = [];
  for (let i = 0; i <= 64; i++) {
    const a = Math.PI + (i / 64) * (Math.PI / 2);
    band.push([c + c * Math.cos(a), c + c * Math.sin(a)]);
  }
  for (let i = 64; i >= 0; i--) {
    const a = Math.PI + (i / 64) * (Math.PI / 2);
    band.push([c + bend * Math.cos(a), c + bend * Math.sin(a)]);
  }
  const rect = (x0: number, y0: number, x1: number, y1: number): Polygon => [
    [
      [x0, y0],
      [x1, y0],
      [x1, y1],
      [x0, y1],
      [x0, y0],
    ],
  ];
  return [
    [[...band, band[0]]],
    rect(c, 0, dims.longArmMm, width),
    rect(0, c, width, dims.shortArmMm),
  ];
}

describe('hexKeyOutline', () => {
  it('spans both arms from the outside corner, an across-corners width wide', () => {
    const outline = hexKeyOutline(key5);
    if (!outline) throw new Error('expected an outline');
    const b = ringBounds(outline);
    expect([b.minX, b.minY, b.maxX, b.maxY]).toEqual(
      [0, 0, 85, 33].map((v) => expect.closeTo(v, 6))
    );
    const atTip = outline.filter(([x]) => x === 85).map(([, y]) => y);
    expect(Math.max(...atTip) - Math.min(...atTip)).toBeCloseTo(5.67, 6);
  });

  it('is one counter-clockwise ring that does not cross itself', () => {
    const outline = hexKeyOutline(key5);
    if (!outline) throw new Error('expected an outline');
    expect(area(outline)).toBeGreaterThan(0);
    const self = polygonClipping.union([closed(outline)]);
    expect(self).toHaveLength(1);
    expect(self[0]).toHaveLength(1);
  });

  it.each([
    { lying: 'on a corner', width: 5, bend: 5 },
    { lying: 'on a corner', width: 5, bend: 7.5 },
    { lying: 'on a flat', width: 5.67, bend: 5 },
    { lying: 'on a flat', width: 5.67, bend: 7.5 },
  ])('holds a key lying $lying, bent at $bend mm', ({ width, bend }) => {
    const outline = hexKeyOutline(key5);
    if (!outline) throw new Error('expected an outline');
    const key = polygonClipping.union(...bentKey(key5, width, bend));
    const outside = polygonClipping.difference(key, [closed(outline)]);
    const missed = outside.flat().reduce((sum, ring) => sum + Math.abs(area(ring)), 0);
    // Chords of the pocket's rounded corner; the fit clearance covers them.
    expect(missed).toBeLessThan(0.05);
  });

  it('refuses dimensions that cannot describe a key', () => {
    expect(hexKeyOutline({ ...key5, shortArmMm: 8 })).toBeNull();
    expect(hexKeyOutline({ ...key5, acrossCornersMm: 4 })).toBeNull();
    expect(hexKeyOutline({ ...key5, longArmMm: Number.NaN })).toBeNull();
  });
});
