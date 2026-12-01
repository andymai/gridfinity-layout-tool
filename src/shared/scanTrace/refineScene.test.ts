import { describe, it, expect, vi } from 'vitest';
import polygonClipping from 'polygon-clipping';
import { coverage, nestShapes, withLostReach, withRefinedShape } from './refineScene';
import type { SceneShape, SceneTrace } from './traceScene';
import type { Point } from './types';

const square = (x0: number, y0: number, x1: number, y1: number): Point[] => [
  { x: x0, y: y0 },
  { x: x1, y: y0 },
  { x: x1, y: y1 },
  { x: x0, y: y1 },
];

const shape = (points: Point[]): SceneShape => ({ imagePoints: points, outputPoints: points });

function sceneOf(...shapes: SceneShape[]): SceneTrace {
  return { shapes, units: 'px', card: null, grid: null, reference: null };
}

describe('coverage', () => {
  it('reads the share of an outline inside another', () => {
    expect(coverage(square(10, 10, 50, 50), square(10, 10, 50, 50))).toBeCloseTo(1, 1);
    expect(coverage(square(10, 10, 50, 50), square(10, 10, 30, 50))).toBeCloseTo(0.5, 1);
    expect(coverage(square(10, 10, 50, 50), square(100, 10, 150, 50))).toBe(0);
  });
});

describe('withRefinedShape', () => {
  const big = shape(square(10, 10, 90, 90));
  const small = shape(square(120, 20, 160, 60));

  it('takes a seeded pass that agrees with the outline it was seeded in', () => {
    const refined = shape(square(12, 12, 88, 88));
    const next = withRefinedShape(sceneOf(big, small), refined, {
      kind: 'seeded',
      index: 0,
    });
    expect(next.shapes).toEqual([refined, small]);
  });

  it('keeps the outline when a seeded pass grabbed far more than the tool', () => {
    const scene = sceneOf(big, small);
    const sheet = shape(square(0, 0, 199, 119));
    const next = withRefinedShape(scene, sheet, {
      kind: 'seeded',
      index: 1,
    });
    expect(next).toBe(scene);
  });

  it('keeps the outline when a seeded pass drew a different object', () => {
    const scene = sceneOf(big, small);
    const next = withRefinedShape(scene, shape(square(10, 10, 90, 90)), {
      kind: 'seeded',
      index: 1,
    });
    expect(next).toBe(scene);
  });

  it('folds in pieces of the same tool the colour pass split apart', () => {
    const left = shape(square(10, 10, 48, 90));
    const right = shape(square(52, 10, 90, 90));
    const whole = shape(square(10, 10, 90, 90));
    const next = withRefinedShape(sceneOf(left, right), whole, {
      kind: 'seeded',
      index: 0,
    });
    expect(next.shapes).toEqual([whole]);
  });

  it('replaces the outline a tap lands in, whatever it agrees with', () => {
    const redrawn = shape(square(115, 15, 175, 75));
    const next = withRefinedShape(sceneOf(big, small), redrawn, {
      kind: 'tapped',
      at: { x: 140, y: 40 },
    });
    expect(next.shapes).toEqual([big, redrawn]);
  });

  it('adds a tool a tap found that the colour pass missed', () => {
    const missed = shape(square(120, 80, 150, 110));
    const next = withRefinedShape(sceneOf(big, small), missed, {
      kind: 'tapped',
      at: { x: 135, y: 95 },
    });
    expect(next.shapes).toEqual([big, small, missed]);
  });
});

describe('withRefinedShape and holes', () => {
  const ring = {
    ...shape(square(10, 10, 90, 90)),
    holes: [shape(square(30, 30, 70, 70))],
  };
  const nut: SceneShape = { ...shape(square(40, 40, 60, 60)), inHole: true };

  it("keeps a tool resting in a redrawn ring's hole", () => {
    const next = withRefinedShape(sceneOf(shape(square(10, 10, 90, 90)), nut), ring, {
      kind: 'seeded',
      index: 0,
    });
    expect(next.shapes).toEqual([ring, nut]);
  });

  it('keeps the in-hole mark on a tool redrawn where it lies', () => {
    const redrawn = shape(square(41, 41, 59, 59));
    const next = withRefinedShape(sceneOf(ring, nut), redrawn, { kind: 'seeded', index: 1 });
    expect(next.shapes[1]).toEqual({ ...redrawn, inHole: true });
  });

  it("marks a tool a tap finds in a ring's hole as lying there", () => {
    const found = shape(square(35, 35, 45, 45));
    const next = withRefinedShape(sceneOf(ring), found, { kind: 'tapped', at: { x: 40, y: 40 } });
    expect(next.shapes.find((s) => s.imagePoints === found.imagePoints)?.inHole).toBe(true);
  });
});

describe('withRefinedShape around a ring', () => {
  // An 80 × 80 ring with a 70 × 70 hole, and a 60 × 60 tool resting in it.
  const ring = { ...shape(square(10, 10, 90, 90)), holes: [shape(square(15, 15, 85, 85))] };
  const tool: SceneShape = { ...shape(square(20, 20, 80, 80)), inHole: true };

  it('keeps the ring when the tool in its hole is redrawn', () => {
    const redrawn = shape(square(21, 21, 79, 79));
    const next = withRefinedShape(sceneOf(ring, tool), redrawn, { kind: 'seeded', index: 1 });
    expect(next.shapes).toEqual([ring, { ...redrawn, inHole: true }]);
  });

  it("measures a ring's agreement on its material, not across its hole", () => {
    // A redraw of the hole's contents is no redraw of the ring.
    const next = withRefinedShape(sceneOf(ring, tool), shape(square(20, 20, 80, 80)), {
      kind: 'seeded',
      index: 0,
    });
    expect(next.shapes).toEqual([ring, tool]);
  });
});

describe('nesting after a merge', () => {
  it('marks a tool in the hole of a ring a tap added round it', () => {
    const tool = shape(square(30, 30, 50, 50));
    const ring = { ...shape(square(10, 10, 70, 70)), holes: [shape(square(20, 20, 60, 60))] };
    const next = withRefinedShape(sceneOf(tool), ring, { kind: 'tapped', at: { x: 15, y: 15 } });
    expect(next.shapes.find((s) => s.imagePoints === tool.imagePoints)?.inHole).toBe(true);
  });

  it('samples a thin ring finely enough to see it matches itself', () => {
    const outer = square(0, 0, 100, 100);
    const hole = square(2, 2, 98, 98);
    expect(coverage(outer, outer, [hole], [hole])).toBeCloseTo(1, 1);
  });

  // Rings in rings: the middle one's centre is the inner one's hole, so it
  // has to be judged from its own material.
  it('keeps a ring in a ring marked only by the ring round it', () => {
    const ring = (a: number, b: number, t: number): SceneShape => ({
      ...shape(square(a, a, b, b)),
      holes: [shape(square(a + t, a + t, b - t, b - t))],
    });
    const middle = { ...ring(20, 80, 5), inHole: true };
    const inner = { ...ring(35, 65, 5), inHole: true };
    const [m, i] = nestShapes([middle, inner]);
    expect(m.inHole).toBeUndefined();
    expect(i.inHole).toBe(true);
  });
});

describe('withLostReach', () => {
  // A handle with a long thin shaft, as the colour pass finds a screwdriver.
  const screwdriver: Point[] = [
    { x: 10, y: 25 },
    { x: 45, y: 25 },
    { x: 45, y: 38 },
    { x: 95, y: 38 },
    { x: 95, y: 42 },
    { x: 45, y: 42 },
    { x: 45, y: 55 },
    { x: 10, y: 55 },
  ];
  const xsOf = (points: readonly Point[]) => points.map((p) => p.x);

  it('joins back a shaft the redraw left out, keeping the redraw’s edge on the handle', () => {
    const joined = withLostReach(screwdriver, square(11, 26, 44, 54));
    expect(joined).not.toBeNull();
    expect(Math.max(...xsOf(joined ?? []))).toBeCloseTo(95, 6);
    expect(Math.min(...xsOf(joined ?? []))).toBeCloseTo(11, 6);
  });

  it('leaves out the colour pass’s halo round the redraw', () => {
    expect(withLostReach(square(8, 23, 47, 57), square(10, 25, 45, 55))).toBeNull();
  });

  it('leaves out a nub too short to be a part of the tool', () => {
    const nub: Point[] = [
      { x: 10, y: 25 },
      { x: 45, y: 25 },
      { x: 45, y: 38 },
      { x: 49, y: 38 },
      { x: 49, y: 42 },
      { x: 45, y: 42 },
      { x: 45, y: 55 },
      { x: 10, y: 55 },
    ];
    expect(withLostReach(nub, square(10, 25, 45, 55))).toBeNull();
  });

  it('leaves out a shadow along the tool’s side, which the redraw was right to drop', () => {
    // The colour pass took a 12-pixel shadow under the whole handle.
    expect(withLostReach(square(10, 25, 45, 67), square(10, 25, 45, 55))).toBeNull();
  });

  it('leaves out a thin strip that runs off the tool’s side without making it longer', () => {
    // A hard shadow cast away from the middle of a tool the redraw drew whole.
    const withStrip: Point[] = [
      { x: 10, y: 40 },
      { x: 110, y: 40 },
      { x: 110, y: 50 },
      { x: 64, y: 50 },
      { x: 64, y: 90 },
      { x: 60, y: 90 },
      { x: 60, y: 50 },
      { x: 10, y: 50 },
    ];
    expect(withLostReach(withStrip, square(10, 40, 110, 50))).toBeNull();
  });

  it('keeps the redraw as it is when a boolean op throws', () => {
    const spy = vi.spyOn(polygonClipping, 'difference').mockImplementation(() => {
      throw new Error('Unable to pop() left SweepEvent');
    });
    try {
      expect(withLostReach(screwdriver, square(11, 26, 44, 54))).toBeNull();
    } finally {
      spy.mockRestore();
    }
  });
});
