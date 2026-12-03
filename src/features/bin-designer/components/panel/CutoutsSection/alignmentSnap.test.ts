import { describe, it, expect } from 'vitest';
import type { Cutout } from '@/features/bin-designer/types';
import {
  alignmentTargets,
  findAlignmentGuides,
  snapToTargets,
  type AlignmentGuide,
  type AlignmentTargets,
} from './alignmentSnap';

const cutout = (overrides: Partial<Cutout> = {}): Cutout => ({
  id: 'still',
  shape: 'rectangle',
  x: 10,
  y: 10,
  width: 20,
  depth: 15,
  cutDepth: 5,
  rotation: 0,
  cornerRadius: 0,
  label: '',
  groupId: null,
  ...overrides,
});

const BIN = { width: 100, depth: 80 };
const targetsOf = (stationary: readonly Cutout[]): AlignmentTargets =>
  alignmentTargets(stationary, BIN.width, BIN.depth);

const at = (guides: readonly AlignmentGuide[], axis: 'x' | 'y', position: number) =>
  guides.filter((g) => g.axis === axis && Math.abs(g.position - position) < 1e-9);

describe('alignmentTargets', () => {
  it('offers the bin walls and centre lines with nothing else on the board', () => {
    expect(targetsOf([])).toEqual({ x: [0, 50, 100], y: [0, 40, 80] });
  });

  it('offers the edges and centre of each shape, read by its turned outline', () => {
    const turned = cutout({ x: 45, y: 20, width: 10, depth: 60, rotation: 90 });
    const { x, y } = targetsOf([turned]);
    expect(x).toEqual(expect.arrayContaining([20, 50, 80]));
    expect(y).toEqual(expect.arrayContaining([45, 50, 55]));
  });

  it('offers every copy of a repeat', () => {
    const repeated = cutout({
      x: 0,
      width: 10,
      array: {
        mode: 'grid',
        cols: 3,
        rows: 1,
        pitchX: 15,
        pitchY: 15,
        count: 3,
        radius: 20,
        startAngle: 0,
        rotateToCenter: false,
      },
    });
    expect(targetsOf([repeated]).x).toEqual(
      expect.arrayContaining([0, 5, 10, 15, 20, 25, 30, 35, 40])
    );
  });

  it('offers nothing for a hidden shape', () => {
    expect(targetsOf([cutout({ hidden: true })])).toEqual(targetsOf([]));
  });
});

describe('snapToTargets', () => {
  const targets = targetsOf([cutout({ x: 10, y: 40, width: 15, depth: 10 })]);

  it('pulls the nearest edge or centre onto its target', () => {
    const moving = { minX: 11.2, minY: 60, maxX: 21.2, maxY: 65 };
    const pull = snapToTargets(moving, targets, 1.5);
    expect(pull.dx).toBeCloseTo(-1.2, 9);
    expect(pull.dy).toBeNull();
  });

  it('pulls by the centre when the centre is closest', () => {
    // Centre at 17.9, and the target's centre is 17.5.
    const moving = { minX: 12.9, minY: 60, maxX: 22.9, maxY: 65 };
    expect(snapToTargets(moving, targets, 1).dx).toBeCloseTo(-0.4, 9);
  });

  it('leaves a selection alone when nothing is in reach', () => {
    const moving = { minX: 3, minY: 60, maxX: 7, maxY: 65 };
    expect(snapToTargets(moving, targets, 1)).toEqual({ dx: null, dy: null });
  });

  it('pulls onto a bin wall and the bin centre', () => {
    const moving = { minX: 45.5, minY: 0.8, maxX: 55.5, maxY: 10.8 };
    const pull = snapToTargets(moving, targetsOf([]), 1);
    expect(pull.dx).toBeCloseTo(-0.5, 9);
    expect(pull.dy).toBeCloseTo(-0.8, 9);
  });

  it('holds a locked axis still', () => {
    const moving = { minX: 11, minY: 40.5, maxX: 21, maxY: 45.5 };
    expect(snapToTargets(moving, targets, 1, { x: true, y: false })).toEqual({
      dx: null,
      dy: -0.5,
    });
  });
});

describe('findAlignmentGuides', () => {
  const targets = targetsOf([cutout({ x: 10, y: 40, width: 15, depth: 10 })]);

  it('marks an edge that sits on a target as aligned', () => {
    const guides = findAlignmentGuides({ minX: 10, minY: 60, maxX: 30, maxY: 70 }, targets, 1);
    expect(at(guides, 'x', 10)).toEqual([{ axis: 'x', position: 10, state: 'aligned' }]);
  });

  it('marks the closest target in reach as near', () => {
    const guides = findAlignmentGuides({ minX: 11, minY: 60, maxX: 31, maxY: 70 }, targets, 1.5);
    expect(at(guides, 'x', 10)).toEqual([{ axis: 'x', position: 10, state: 'near' }]);
  });

  it('shows no near line for an edge that already sits on a target', () => {
    // minX sits on 10, the centre at 25.3 is near 25, and maxX at 40.6 is near nothing.
    const guides = findAlignmentGuides({ minX: 10, minY: 60, maxX: 40.6, maxY: 70 }, targets, 1);
    expect(guides.filter((g) => g.axis === 'x')).toEqual([
      { axis: 'x', position: 10, state: 'aligned' },
      { axis: 'x', position: 25, state: 'near' },
    ]);
  });

  it('draws nothing out of reach', () => {
    const guides = findAlignmentGuides({ minX: 3, minY: 60, maxX: 7, maxY: 66 }, targets, 1);
    expect(guides).toEqual([]);
  });

  it('draws one line per position, aligned over near', () => {
    // minX sits on 10. maxX at 10.5 is near 10 too, on the same line.
    const both = targetsOf([cutout({ x: 10, y: 40, width: 15, depth: 10 })]);
    const guides = findAlignmentGuides({ minX: 10, minY: 60, maxX: 10.5, maxY: 61 }, both, 1);
    expect(at(guides, 'x', 10)).toEqual([{ axis: 'x', position: 10, state: 'aligned' }]);
  });

  it('marks the bin centre line', () => {
    const guides = findAlignmentGuides({ minX: 45, minY: 60, maxX: 55, maxY: 70 }, targets, 1);
    expect(at(guides, 'x', 50)).toEqual([{ axis: 'x', position: 50, state: 'aligned' }]);
  });
});
