import { describe, it, expect } from 'vitest';
import type { PathPoint } from '@/shared/types/bin';
import { inwardDeviation } from './inwardDeviation';
import type { Pt } from './runs';

const corner = (x: number, y: number): PathPoint => ({
  x,
  y,
  handleIn: null,
  handleOut: null,
  symmetric: false,
});

const box = (x0: number, y0: number, x1: number, y1: number): PathPoint[] => [
  corner(x0, y0),
  corner(x1, y0),
  corner(x1, y1),
  corner(x0, y1),
];

/** A dense square ring, a point every quarter millimetre, as a scan delivers one. */
function denseBox(x0: number, y0: number, x1: number, y1: number): Pt[] {
  const corners = [
    { x: x0, y: y0 },
    { x: x1, y: y0 },
    { x: x1, y: y1 },
    { x: x0, y: y1 },
  ];
  return corners.flatMap((a, i) => {
    const b = corners[(i + 1) % 4];
    const n = Math.round(Math.hypot(b.x - a.x, b.y - a.y) / 0.25);
    return Array.from({ length: n }, (_, k) => ({
      x: a.x + ((b.x - a.x) * k) / n,
      y: a.y + ((b.y - a.y) * k) / n,
    }));
  });
}

describe('inwardDeviation', () => {
  const original = { outline: denseBox(0, 0, 20, 10), holes: [] };

  it('is zero for the same pocket and for a larger one', () => {
    expect(inwardDeviation({ path: box(0, 0, 20, 10), holes: [] }, original)).toBeLessThan(1e-9);
    expect(inwardDeviation({ path: box(-1, -1, 21, 11), holes: [] }, original)).toBe(0);
  });

  it('measures a pocket shrunk on one side by how far it shrank', () => {
    expect(inwardDeviation({ path: box(0, 0, 19.7, 10), holes: [] }, original)).toBeCloseTo(0.3, 6);
  });

  it('finds a notch that reaches into the pocket between its corners', () => {
    const notched = [
      corner(0, 0),
      corner(9, 0),
      corner(10, 0.4),
      corner(11, 0),
      corner(20, 0),
      corner(20, 10),
      corner(0, 10),
    ];
    expect(inwardDeviation({ path: notched, holes: [] }, original)).toBeCloseTo(0.4, 6);
  });

  it('counts an island that grows into the pocket, and not one that shrinks', () => {
    const holed = { outline: denseBox(0, 0, 20, 10), holes: [denseBox(8, 3, 12, 7)] };
    const grown = { path: box(0, 0, 20, 10), holes: [box(7.5, 3, 12, 7)] };
    const shrunk = { path: box(0, 0, 20, 10), holes: [box(8.5, 3.5, 11.5, 6.5)] };
    expect(inwardDeviation(grown, holed)).toBeCloseTo(0.5, 6);
    expect(inwardDeviation(shrunk, holed)).toBeLessThan(1e-9);
  });

  it('counts an island that appears inside the pocket away from its edges', () => {
    const cleaned = { path: box(0, 0, 20, 10), holes: [box(4, 4, 6, 6)] };
    expect(inwardDeviation(cleaned, original)).toBeGreaterThan(1);
  });

  it('measures curves as the builder cuts them, where chords cut inside the curve', () => {
    // A circle of radius 10 drawn as four cubics, the standard approximation
    // that never dips inside the true circle; the dense original lies on it.
    const k = 0.5523 * 10;
    const circle: PathPoint[] = [
      { x: 10, y: 0, handleIn: { dx: 0, dy: -k }, handleOut: { dx: 0, dy: k }, symmetric: true },
      { x: 0, y: 10, handleIn: { dx: k, dy: 0 }, handleOut: { dx: -k, dy: 0 }, symmetric: true },
      { x: -10, y: 0, handleIn: { dx: 0, dy: k }, handleOut: { dx: 0, dy: -k }, symmetric: true },
      { x: 0, y: -10, handleIn: { dx: -k, dy: 0 }, handleOut: { dx: k, dy: 0 }, symmetric: true },
    ];
    const dense = Array.from({ length: 720 }, (_, i) => ({
      x: 10 * Math.cos((i * Math.PI) / 360),
      y: 10 * Math.sin((i * Math.PI) / 360),
    }));
    // Twelve chords a quarter turn sag 10 (1 - cos 3.75°) inside the circle.
    const sag = 10 * (1 - Math.cos((3.75 * Math.PI) / 180));
    const measured = inwardDeviation({ path: circle, holes: [] }, { outline: dense, holes: [] });
    expect(measured).toBeGreaterThan(0.8 * sag);
    expect(measured).toBeLessThan(1.2 * sag);
  });
});
