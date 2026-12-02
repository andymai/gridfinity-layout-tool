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

describe('planMorph', () => {
  it('pairs each tool with the one it overlaps most, and fades the rest', () => {
    const from = [box(0, 0, 10, 10), box(100, 100, 110, 110)];
    const to = [box(1, 1, 11, 11), box(50, 50, 60, 60)];
    const steps = planMorph(from, to);
    expect(steps.map((s) => s.fade)).toEqual([null, 'in', 'out']);
  });

  it('starts at the old outlines and ends on the new ones', () => {
    const from = [box(0, 0, 10, 10)];
    const to = [box(2, 2, 14, 14)];
    const [step] = planMorph(from, to);
    const start = morphAt([step], 0)[0];
    const end = morphAt([step], 1)[0];
    start.points.forEach((p, i) => expect(near(p, step.from[i])).toBe(true));
    end.points.forEach((p, i) => expect(near(p, step.to[i])).toBe(true));
    // Each point lands on the new ring near where it set off, so no outline spins.
    const travel = Math.max(
      ...step.from.map((p, i) => Math.hypot(p.x - step.to[i].x, p.y - step.to[i].y))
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
