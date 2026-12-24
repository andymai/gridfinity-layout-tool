// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { cpuTimeMs, timeBudget } from '@/test/timeBudget';
import { enclosed, insideRings, overlapDepth, pointToRings, type Pt } from './ringDistance';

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

describe('pointToRings', () => {
  const square: Pt[] = [
    { x: 0, y: 0 },
    { x: 10, y: 0 },
    { x: 10, y: 10 },
    { x: 0, y: 10 },
  ];
  const far: Pt[] = square.map(({ x, y }) => ({ x: x + 100, y }));

  it('measures to the nearest edge of the nearest ring, the closing edge too', () => {
    expect(pointToRings({ x: -3, y: 5 }, [far, square])).toBeCloseTo(3);
    expect(pointToRings({ x: 13, y: 14 }, [square])).toBeCloseTo(5);
  });
});

describe('enclosed', () => {
  const framed = [square(0, 0, 30), square(5, 5, 20)];

  it('finds a pocket inside the cut area of another', () => {
    expect(enclosed([square(1, 1, 2)], framed)).toBe(true);
    expect(enclosed(framed, [square(1, 1, 2)])).toBe(true);
  });

  it('leaves out a pocket placed in an island of another', () => {
    expect(enclosed([square(10, 10, 10)], framed)).toBe(false);
  });

  it('finds a piece of one opening inside another when their first pieces are apart', () => {
    const a = [square(100, 100, 5), square(0, 0, 20)];
    const b = [square(200, 0, 5), square(5, 5, 5)];
    expect(enclosed(a, b)).toBe(true);
    expect(enclosed(b, a)).toBe(true);
    expect(enclosed(a, [square(200, 0, 5), square(50, 50, 5)])).toBe(false);
  });
});

describe('overlapDepth', () => {
  const near = (value: number, expected: number): void => {
    expect(value).toBeLessThanOrEqual(expected + 1e-9);
    expect(value).toBeGreaterThan(expected - 0.01);
  };

  it('reads a side-by-side overlap as its depth, and zero when the areas only touch or part', () => {
    near(overlapDepth([square(0, 0, 20)], [square(17, 0, 20)]), 3);
    near(overlapDepth([square(0, 0, 20)], [square(16.63, 0, 20)]), 3.37);
    expect(overlapDepth([square(0, 0, 10)], [square(10, 0, 10)])).toBe(0);
    expect(overlapDepth([square(0, 0, 10)], [square(12, 0, 10)])).toBe(0);
  });

  it('reads a shape on its twin as the full width, however close their edges run', () => {
    near(overlapDepth([square(0, 0, 20)], [square(0, 0, 20)]), 20);
    near(overlapDepth([square(0, 0, 20)], [square(0.1, 0, 20)]), 19.9);
    near(overlapDepth([square(0, 0, 20)], [square(2, 0, 20)]), 18);
  });

  it('reads a shape inside another as its own width', () => {
    near(overlapDepth([square(0, 0, 20)], [square(4, 5, 8)]), 8);
  });

  it('reads no overlap for a pocket placed in an island of another', () => {
    expect(overlapDepth([square(0, 0, 30), square(5, 5, 20)], [square(10, 10, 10)])).toBe(0);
  });

  it('stops after a fixed number of probes, so a huge overlap stays cheap', () => {
    const far = 1e8;
    const bar = (y: number): Pt[] => [
      { x: -far, y },
      { x: far, y },
      { x: far, y: y + 2 },
      { x: -far, y: y + 2 },
    ];
    const started = cpuTimeMs();
    near(overlapDepth([bar(0)], [bar(1)]), 1);
    near(overlapDepth([square(-far, -far, 2 * far)], [square(-far, -far, 2 * far)]), 2 * far);
    expect(cpuTimeMs() - started).toBeLessThan(timeBudget(200));
  });

  it('ends far from the origin, where a small step is lost to rounding', () => {
    // At 1e17 a double steps by 16, so a strip 32 wide and 1 deep spans two
    // steps while its first cells are 1 wide.
    const strip: Pt[] = [
      { x: 1e17, y: 0 },
      { x: 1e17 + 32, y: 0 },
      { x: 1e17 + 32, y: 1 },
      { x: 1e17, y: 1 },
    ];
    const started = cpuTimeMs();
    expect(overlapDepth([strip], [strip])).toBeGreaterThanOrEqual(0);
    expect(overlapDepth([square(0, 0, Infinity)], [square(0, 0, Infinity)])).toBe(0);
    expect(cpuTimeMs() - started).toBeLessThan(timeBudget(200));
  });
});
