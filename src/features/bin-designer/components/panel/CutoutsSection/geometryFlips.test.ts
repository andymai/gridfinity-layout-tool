import { describe, it, expect } from 'vitest';
import type { Cutout, PathPoint } from '@/features/bin-designer/types';
import { depthAt, fromSplitFrame, toSplitFrame } from '@/shared/utils/cutoutSplit';
import { cutoutPatternBounds } from './cutoutGroups';
import {
  flipCutoutHorizontal,
  flipCutoutVertical,
  flipSelectionHorizontal,
  flipSelectionVertical,
} from './geometryFlips';

const corner = (x: number, y: number): PathPoint => ({
  x,
  y,
  handleIn: null,
  handleOut: null,
  symmetric: false,
});

function pocket(overrides: Partial<Cutout> = {}): Cutout {
  return {
    id: 'p',
    shape: 'rectangle',
    x: 20,
    y: 30,
    width: 40,
    depth: 20,
    cutDepth: 10,
    rotation: 0,
    cornerRadius: 0,
    label: '',
    groupId: null,
    split: { a: { x: -5, y: -10 }, b: { x: 3, y: 10 }, cutDepth: 4 },
    ...overrides,
  };
}

const L_PATH = [corner(20, 30), corner(60, 30), corner(60, 40), corner(35, 50), corner(20, 50)];

/** The depth under a world point, read the way the builder reads it. */
const depthUnder = (c: Cutout, x: number, y: number): number => depthAt(c, toSplitFrame(c, x, y));

describe.each([
  ['horizontal', flipCutoutHorizontal, (x: number, y: number, cx: number) => [2 * cx - x, y]],
  [
    'vertical',
    flipCutoutVertical,
    (x: number, y: number, _cx: number, cy: number) => [x, 2 * cy - y],
  ],
] as const)('a %s flip', (_name, flip, mirror) => {
  it.each([
    ['an unturned rectangle', pocket()],
    ['a turned rectangle', pocket({ rotation: 30 })],
    ['a turned round', pocket({ shape: 'circle', rotation: 70 })],
    ['a path', pocket({ shape: 'path', path: L_PATH })],
    ['a turned path', pocket({ shape: 'path', path: L_PATH, rotation: 30 })],
    ['a path on its side', pocket({ shape: 'path', path: L_PATH, rotation: 90 })],
  ])('keeps each depth on its mirrored half of %s', (_shape, before) => {
    const after = { ...before, ...flip(before) };
    const cx = before.x + before.width / 2;
    const cy = before.y + before.depth / 2;
    for (const own of [
      { x: -12, y: 2 },
      { x: 12, y: -2 },
      { x: -2, y: 7 },
      { x: 8, y: 6 },
    ]) {
      const p = fromSplitFrame(before, own);
      const [mx, my] = mirror(p.x, p.y, cx, cy);
      expect(depthUnder(after, mx, my)).toBe(depthUnder(before, p.x, p.y));
    }
  });

  it('leaves a pocket without a split without one', () => {
    expect('split' in flip(pocket({ split: undefined }))).toBe(false);
  });
});

it('turns the lean of a path over only front to back', () => {
  const leaning = pocket({ shape: 'path', path: L_PATH, split: undefined, leanDeg: 20 });
  expect(flipCutoutVertical(leaning).leanDeg).toBe(-20);
  expect('leanDeg' in flipCutoutHorizontal(leaning)).toBe(false);
});

describe('flipping a path with an island', () => {
  const island = [corner(30, 35), corner(40, 35), corner(40, 45)];
  const path = pocket({ shape: 'path', path: L_PATH, holes: [island], split: undefined });

  it('mirrors the island with its outline left to right', () => {
    const flipped = flipCutoutHorizontal(path);
    // The outline spans 20 to 60, so it mirrors about x = 40.
    expect(flipped.holes?.[0].map((p) => p.x)).toEqual([50, 40, 40]);
    expect(flipped.holes?.[0].map((p) => p.y)).toEqual([35, 35, 45]);
  });

  it('mirrors the island with its outline top to bottom', () => {
    const flipped = flipCutoutVertical(path);
    // The outline spans 30 to 50, so it mirrors about y = 40.
    expect(flipped.holes?.[0].map((p) => p.y)).toEqual([45, 45, 35]);
  });
});

describe.each([
  ['horizontal', flipSelectionHorizontal, 'minX', 'maxX'],
  ['vertical', flipSelectionVertical, 'minY', 'maxY'],
] as const)('a %s flip of a selection', (_name, flip, low, high) => {
  it('keeps the span and the gap beside a turned path with no symmetry', () => {
    const turned = pocket({ id: 'p', shape: 'path', path: L_PATH, rotation: 30, split: undefined });
    const block = pocket({ id: 'r', x: 80, y: 90, width: 10, depth: 12, split: undefined });
    const before = [turned, block].map((c) => cutoutPatternBounds(c));
    const updates = flip([turned, block]);
    const after = [turned, block].map((c) => cutoutPatternBounds({ ...c, ...updates.get(c.id) }));
    const center = Math.min(...before.map((b) => b[low])) + Math.max(...before.map((b) => b[high]));
    before.forEach((b, i) => {
      expect(after[i][low]).toBeCloseTo(center - b[high], 6);
      expect(after[i][high]).toBeCloseTo(center - b[low], 6);
    });
  });
});
