// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { timeBudget } from '@/test/timeBudget';
import { insideRings, reachInto, type Pt } from './ringDistance';

const square = (x: number, y: number, size: number): Pt[] => [
  { x, y },
  { x: x + size, y },
  { x: x + size, y: y + size },
  { x, y: y + size },
];

describe('insideRings', () => {
  it('reads an island ring as a hole in the outline around it', () => {
    const framed = [square(0, 0, 20), square(5, 5, 10)];
    expect(insideRings(framed, { x: 2, y: 10 })).toBe(true);
    expect(insideRings(framed, { x: 10, y: 10 })).toBe(false);
  });
});

describe('reachInto', () => {
  it('reads how deep one outline reaches into another, and zero when it stays out', () => {
    expect(reachInto([square(0, 0, 20)], [square(17, 0, 20)])).toBeCloseTo(3);
    expect(reachInto([square(0, 0, 10)], [square(12, 0, 10)])).toBe(0);
  });

  it('samples a long edge, so a reach between its corners still counts', () => {
    const bar = [
      { x: 0, y: 7 },
      { x: 40, y: 7 },
      { x: 40, y: 8 },
      { x: 0, y: 8 },
    ];
    expect(reachInto([bar], [square(15, 2, 10)])).toBeCloseTo(5);
  });

  it('reads the deepest point to within an eighth of a millimetre between samples', () => {
    // The square is 10.6 mm across, so its deepest point, 5.3 mm in, falls
    // between whole millimetres along the bar.
    const bar = [
      { x: 0, y: 7.3 },
      { x: 40, y: 7.3 },
      { x: 40, y: 8.3 },
      { x: 0, y: 8.3 },
    ];
    const reach = reachInto([bar], [square(15, 2, 10.6)]);
    expect(reach).toBeLessThanOrEqual(5.3);
    expect(reach).toBeGreaterThan(5.3 - 0.125);
  });

  it('samples only where an edge crosses the other outline, so a huge edge stays cheap', () => {
    const far = 1e8;
    const bar = [
      { x: -far, y: 7 },
      { x: far, y: 7 },
      { x: far, y: 8 },
      { x: -far, y: 8 },
    ];
    const started = performance.now();
    expect(reachInto([bar], [square(15, 2, 10)])).toBeGreaterThan(5 - 0.125);
    expect(reachInto([square(-far, -far, 2 * far)], [square(15, 2, 10)])).toBe(0);
    expect(performance.now() - started).toBeLessThan(timeBudget(200));
  });

  it('shares one sample budget across every edge, so many crossing edges stay cheap', () => {
    const zigzag: Pt[] = [];
    for (let i = 0; i < 8000; i++) zigzag.push({ x: i % 2 === 0 ? -1e6 : 1e6, y: i * 0.001 });
    const started = performance.now();
    expect(reachInto([zigzag], [square(-1e6, -1, 2e6)])).toBeGreaterThan(0);
    expect(performance.now() - started).toBeLessThan(timeBudget(300));
  });
});
