import { describe, expect, it } from 'vitest';
import type { Point, SceneShape } from '@/shared/scanTrace';
import { morphAt, planMorph, resampleRing } from './outlineMorph';

const box = (x0: number, y0: number, x1: number, y1: number): SceneShape => {
  const points = [
    { x: x0, y: y0 },
    { x: x1, y: y0 },
    { x: x1, y: y1 },
    { x: x0, y: y1 },
  ];
  return { imagePoints: points, outputPoints: points };
};

const near = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y) < 1e-9;

describe('resampleRing', () => {
  it('spaces the points evenly along the ring, corners or not', () => {
    const ring = resampleRing(box(0, 0, 10, 10).imagePoints, 8);
    expect(ring).toHaveLength(8);
    const steps = ring.map((p, i) => {
      const q = ring[(i + 1) % ring.length];
      return Math.abs(q.x - p.x) + Math.abs(q.y - p.y);
    });
    for (const step of steps) expect(step).toBeCloseTo(5);
  });
});

/** Whether `p` lies on the outline of the box from (x0, y0) to (x1, y1). */
const onBox = (p: Point, x0: number, y0: number, x1: number, y1: number) => {
  const inside = p.x >= x0 - 1e-9 && p.x <= x1 + 1e-9 && p.y >= y0 - 1e-9 && p.y <= y1 + 1e-9;
  const edge = [p.x - x0, x1 - p.x, p.y - y0, y1 - p.y].some((d) => Math.abs(d) < 1e-9);
  return inside && edge;
};

describe('planMorph', () => {
  it('pairs each tool with the one it overlaps most, and fades the rest', () => {
    // The new tool overlaps both old ones, the second more.
    const from = [box(0, 0, 10, 10), box(6, 0, 16, 10), box(100, 100, 110, 110)];
    const to = [box(7, 0, 17, 10), box(50, 50, 60, 60)];
    const steps = planMorph(from, to);

    expect(steps.map((s) => s.fade)).toEqual([null, 'in', 'out', 'out']);
    expect(steps[0].from.every((p) => onBox(p, 6, 0, 16, 10))).toBe(true);
    expect(steps[0].to.every((p) => onBox(p, 7, 0, 17, 10))).toBe(true);
  });

  it('starts on the old outline and ends on the new one', () => {
    const [step] = planMorph([box(0, 0, 10, 10)], [box(2, 2, 14, 14)]);
    const start = morphAt([step], 0)[0];
    const end = morphAt([step], 1)[0];
    expect(start.points).toHaveLength(96);
    expect(start.points.every((p) => onBox(p, 0, 0, 10, 10))).toBe(true);
    expect(end.points.every((p) => onBox(p, 2, 2, 14, 14))).toBe(true);
    const half = morphAt([step], 0.5)[0];
    half.points.forEach((p, i) =>
      expect(
        near(p, {
          x: (start.points[i].x + end.points[i].x) / 2,
          y: (start.points[i].y + end.points[i].y) / 2,
        })
      ).toBe(true)
    );
    // Each point lands on the new ring near where it set off, so no outline spins.
    const travel = Math.max(
      ...start.points.map((p, i) => Math.hypot(p.x - end.points[i].x, p.y - end.points[i].y))
    );
    expect(travel).toBeLessThan(6);
  });

  it('grows a new tool from its centre, and shrinks a dropped one to its own', () => {
    const steps = planMorph([box(0, 0, 10, 10)], [box(40, 40, 60, 60)]);
    const grown = steps.find((s) => s.fade === 'in');
    const dropped = steps.find((s) => s.fade === 'out');
    expect(grown?.from.every((p) => near(p, { x: 50, y: 50 }))).toBe(true);
    expect(dropped?.to.every((p) => near(p, { x: 5, y: 5 }))).toBe(true);
    expect(morphAt(steps, 0.25).map((ring) => ring.opacity)).toEqual([0.25, 0.75]);
  });
});
