import { describe, it, expect } from 'vitest';
import type { MultiPolygon } from 'polygon-clipping';
import { dilateRings } from './roundDilation';

interface Pt {
  readonly x: number;
  readonly y: number;
}

const square = (x: number, y: number, size: number): Pt[] => [
  { x, y },
  { x: x + size, y },
  { x: x + size, y: y + size },
  { x, y: y + size },
];

function inRing(ring: readonly [number, number][], x: number, y: number): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, ay] = ring[i];
    const [bx, by] = ring[j];
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
  }
  return inside;
}

const covers = (region: MultiPolygon, x: number, y: number): boolean =>
  region.some(([outer, ...holes]) => inRing(outer, x, y) && !holes.some((h) => inRing(h, x, y)));

function distanceToSegment(x: number, y: number, a: Pt, b: Pt): number {
  const ex = b.x - a.x;
  const ey = b.y - a.y;
  const k = Math.max(0, Math.min(1, ((x - a.x) * ex + (y - a.y) * ey) / (ex * ex + ey * ey)));
  return Math.hypot(x - a.x - ex * k, y - a.y - ey * k);
}

function distanceToArea(ring: readonly Pt[], x: number, y: number): number {
  if (
    inRing(
      ring.map((p): [number, number] => [p.x, p.y]),
      x,
      y
    )
  )
    return 0;
  return Math.min(...ring.map((a, i) => distanceToSegment(x, y, a, ring[(i + 1) % ring.length])));
}

/** Every sample on a lattice agrees with the true distance, away from the boundary. */
function expectGrownBy(region: MultiPolygon, ring: readonly Pt[], by: number): void {
  const xs = ring.map((p) => p.x);
  const ys = ring.map((p) => p.y);
  const [x0, x1] = [Math.min(...xs) - by - 1, Math.max(...xs) + by + 1];
  const [y0, y1] = [Math.min(...ys) - by - 1, Math.max(...ys) + by + 1];
  for (let x = x0; x <= x1; x += 0.37) {
    for (let y = y0; y <= y1; y += 0.37) {
      const d = distanceToArea(ring, x, y);
      if (Math.abs(d - by) < by * 0.02) continue;
      expect(covers(region, x, y), `(${x.toFixed(2)}, ${y.toFixed(2)})`).toBe(d <= by);
    }
  }
}

describe('dilateRings', () => {
  it('grows a square by the distance along its sides', () => {
    const [[outer]] = dilateRings([square(0, 0, 10)], 1) ?? [];
    const xs = outer.map(([x]) => x);
    const ys = outer.map(([, y]) => y);
    expect(Math.min(...xs)).toBeCloseTo(-1, 6);
    expect(Math.max(...xs)).toBeCloseTo(11, 6);
    expect(Math.min(...ys)).toBeCloseTo(-1, 6);
    expect(Math.max(...ys)).toBeCloseTo(11, 6);
  });

  it('rounds the corners it grows', () => {
    const [[outer]] = dilateRings([square(0, 0, 10)], 2) ?? [];
    const past = outer.filter(([x, y]) => x > 10 + 1e-6 && y > 10 + 1e-6);
    expect(past.length).toBeGreaterThan(1);
    for (const [x, y] of past) expect(Math.hypot(x - 10, y - 10)).toBeCloseTo(2, 5);
  });

  it('fills an inlet narrower than twice the growth and keeps a wider one', () => {
    const comb: Pt[] = [
      { x: 0, y: 0 },
      { x: 30, y: 0 },
      { x: 30, y: 20 },
      { x: 21, y: 20 },
      { x: 21, y: 5 },
      { x: 16, y: 5 },
      { x: 16, y: 20 },
      { x: 9, y: 20 },
      { x: 9, y: 5 },
      { x: 8, y: 5 },
      { x: 8, y: 20 },
      { x: 0, y: 20 },
    ];
    const region = dilateRings([comb], 1);
    expect(region).not.toBeNull();
    expect(covers(region ?? [], 8.5, 15)).toBe(true);
    expect(covers(region ?? [], 18.5, 15)).toBe(false);
    expectGrownBy(region ?? [], comb, 1);
  });

  it('reads a ring the same whichever way it winds', () => {
    const ring = square(0, 0, 10);
    expect(dilateRings([[...ring].reverse()], 1)).toEqual(dilateRings([ring], 1));
  });

  it('joins rings that meet once grown', () => {
    const region = dilateRings([square(0, 0, 10), [...square(11, 0, 10)].reverse()], 1);
    expect(region).toHaveLength(1);
    expect(covers(region ?? [], 10.5, 5)).toBe(true);
  });

  it('grows a ragged outline to the true distance everywhere', () => {
    const ragged: Pt[] = Array.from({ length: 90 }, (_, i) => {
      const a = (i / 90) * Math.PI * 2;
      const r = 20 + 6 * Math.sin(a * 5) + 2 * Math.sin(a * 17);
      return { x: r * Math.cos(a), y: r * Math.sin(a) };
    });
    for (const by of [0.6, 3]) expectGrownBy(dilateRings([ragged], by) ?? [], ragged, by);
  });

  it('grows a corner the ring repeats, closed or not', () => {
    const [a, b, c, d] = square(0, 0, 10);
    for (const ring of [
      [a, b, c, d, a],
      [a, b, b, c, d],
    ]) {
      const region = dilateRings([ring], 1);
      expect(covers(region ?? [], -0.6, -0.6)).toBe(true);
      expect(covers(region ?? [], 10.6, -0.6)).toBe(true);
      expectGrownBy(region ?? [], square(0, 0, 10), 1);
    }
  });

  it('skips rings too short to enclose anything', () => {
    expect(dilateRings([], 1)).toEqual([]);
    expect(
      dilateRings(
        [
          [
            { x: 0, y: 0 },
            { x: 1, y: 0 },
          ],
        ],
        1
      )
    ).toEqual([]);
  });
});
