import { describe, expect, it } from 'vitest';
import { CUTOUT_CHANGE_LIMITS } from '@/agent/contract';
import type { Point } from '@/shared/scanTrace/types';
import { alignedOutline } from './pocketOutline';

type Ring = readonly (readonly [number, number])[];

const boxOf = (ring: Ring): { left: number; bottom: number; width: number; depth: number } => {
  const xs = ring.map(([x]) => x);
  const ys = ring.map(([, y]) => y);
  const left = Math.min(...xs);
  const bottom = Math.min(...ys);
  return { left, bottom, width: Math.max(...xs) - left, depth: Math.max(...ys) - bottom };
};

// Twice the area that the ring holds, positive when it runs counter-clockwise in a frame with y up.
const turn = (ring: Ring): number =>
  ring.reduce((sum, [x, y], i) => {
    const [nx, ny] = ring[(i + 1) % ring.length];
    return sum + x * ny - nx * y;
  }, 0);

const rotated = (points: readonly Point[], degrees: number): Point[] => {
  const cos = Math.cos((degrees * Math.PI) / 180);
  const sin = Math.sin((degrees * Math.PI) / 180);
  return points.map(({ x, y }) => ({ x: 300 + x * cos - y * sin, y: 200 + x * sin + y * cos }));
};

const bar: Point[] = [
  { x: 0, y: 0 },
  { x: 100, y: 0 },
  { x: 100, y: 20 },
  { x: 0, y: 20 },
];

// A hook: a long bar with a short leg at one end, which a mirror turns into its other hand.
const hook: Point[] = [
  { x: 0, y: 0 },
  { x: 120, y: 0 },
  { x: 120, y: 40 },
  { x: 100, y: 40 },
  { x: 100, y: 12 },
  { x: 0, y: 12 },
];

describe('alignedOutline', () => {
  it('puts the corner of the box at 0, 0 and keeps the long side and the unit', () => {
    const outline = alignedOutline(bar, 'mm');
    expect(outline).toMatchObject({ units: 'mm', long: 100 });
    expect(boxOf(outline?.points ?? [])).toEqual({ left: 0, bottom: 0, width: 100, depth: 20 });
  });

  it.each([17, 90, 135, 250])(
    'lays the long side along x for a tool that lies at %i degrees',
    (degrees) => {
      const outline = alignedOutline(rotated(bar, degrees), 'px');
      const box = boxOf(outline?.points ?? []);
      expect(outline?.long).toBeCloseTo(100, 1);
      expect(box.width).toBeCloseTo(100, 1);
      expect(box.depth).toBeCloseTo(20, 1);
      expect([box.left, box.bottom]).toEqual([0, 0]);
    }
  );

  it.each([0, 40, 90, 200])(
    'keeps the hand of the tool as the camera sees it, at %i degrees',
    (degrees) => {
      const seen = rotated(hook, degrees);
      const outline = alignedOutline(seen, 'mm');
      // The photo has y down, so the same ring runs the other way round in the frame of the floor.
      const fromAbove = -turn(seen.map(({ x, y }): [number, number] => [x, y]));
      expect(Math.sign(turn(outline?.points ?? []))).toBe(Math.sign(fromAbove));
      expect(Math.abs(turn(outline?.points ?? []))).toBeCloseTo(Math.abs(fromAbove), 0);
    }
  );

  it('thins a traced outline to the points of one ring, close to the trace', () => {
    const traced = Array.from({ length: 3000 }, (_, i): Point => {
      const angle = (i / 3000) * 2 * Math.PI;
      const radius = 1 + 0.004 * Math.sin(angle * 150);
      return { x: 400 + 180 * radius * Math.cos(angle), y: 300 + 40 * radius * Math.sin(angle) };
    });
    const outline = alignedOutline(traced, 'px');
    const box = boxOf(outline?.points ?? []);
    expect(outline?.points.length).toBeGreaterThan(20);
    expect(outline?.points.length).toBeLessThanOrEqual(CUTOUT_CHANGE_LIMITS.PATH_POINTS);
    expect(box.width).toBeGreaterThan(355);
    expect(box.width).toBeLessThan(363);
    expect(box.depth).toBeGreaterThan(78);
    expect(box.depth).toBeLessThan(82);
    expect(outline?.long).toBeCloseTo(box.width, 2);
  });

  it('thins a rough outline further, until it fits one ring', () => {
    const rough = Array.from({ length: 3000 }, (_, i): Point => {
      const angle = (i / 3000) * 2 * Math.PI;
      const radius = 200 + 5 * Math.sin(angle * 300);
      return { x: 500 + radius * Math.cos(angle), y: 400 + 0.5 * radius * Math.sin(angle) };
    });
    const outline = alignedOutline(rough, 'px');
    const box = boxOf(outline?.points ?? []);
    expect(outline?.points.length).toBeGreaterThan(8);
    expect(outline?.points.length).toBeLessThanOrEqual(CUTOUT_CHANGE_LIMITS.PATH_POINTS);
    expect(box.width).toBeGreaterThan(370);
    expect(box.width).toBeLessThan(412);
  });

  it('rounds each point to a hundredth', () => {
    const odd: Point[] = [
      { x: 0, y: 0 },
      { x: 100.123, y: 0 },
      { x: 100.123, y: 20.456 },
      { x: 0, y: 20.456 },
    ];
    const outline = alignedOutline(rotated(odd, 33), 'mm');
    expect(boxOf(outline?.points ?? [])).toEqual({
      left: 0,
      bottom: 0,
      width: 100.12,
      depth: 20.46,
    });
  });

  it('gives no outline for points that hold no area', () => {
    expect(alignedOutline([], 'mm')).toBeNull();
    expect(alignedOutline(bar.slice(0, 2), 'mm')).toBeNull();
    expect(
      alignedOutline(
        [
          { x: 0, y: 0 },
          { x: 5, y: 5 },
          { x: 10, y: 10 },
        ],
        'mm'
      )
    ).toBeNull();
    expect(alignedOutline([...bar, { x: Number.NaN, y: 1 }], 'mm')).toBeNull();
  });
});
