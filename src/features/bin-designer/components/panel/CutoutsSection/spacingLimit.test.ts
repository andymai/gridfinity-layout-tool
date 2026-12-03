// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import type { BinParams, Cutout, CutoutSpacing } from '@/features/bin-designer/types';
import {
  clearsSpacing,
  limitMove,
  limitResize,
  resizeField,
  spacingField,
  spacingRule,
  type Offset,
  type Rect,
} from './spacingLimit';
import { resizeAnchor } from './geometryResize';

const FLAT = {
  ...DEFAULT_BIN_PARAMS.base,
  style: 'flat',
  solid: true,
  stackingLip: false,
} as const;
const BOARD = { width: 100, depth: 100 };
const KEEP: CutoutSpacing = { keepApart: true, gapMm: 2, measureFrom: 'hole' };
const START: Offset = { dx: 0, dy: 0 };

function bin(spacing: CutoutSpacing = KEEP): BinParams {
  return {
    ...DEFAULT_BIN_PARAMS,
    style: 'solid',
    base: FLAT,
    wallThickness: 1.2,
    cutoutConfig: { ...DEFAULT_BIN_PARAMS.cutoutConfig, spacing },
  };
}

function pocket(id: string, overrides: Partial<Cutout> = {}): Cutout {
  return {
    id,
    shape: 'rectangle',
    x: 20,
    y: 20,
    width: 20,
    depth: 20,
    cutDepth: 5,
    rotation: 0,
    cornerRadius: 0,
    label: '',
    groupId: null,
    chamferWidth: 0,
    ...overrides,
  };
}

const fieldFor = (cutouts: Cutout[], params = bin()) =>
  spacingField(cutouts, new Set(['a']), spacingRule(params, BOARD));

const expectAt = (at: Offset, dx: number, dy: number): void => {
  expect(at.dx).toBeCloseTo(dx, 2);
  expect(at.dy).toBeCloseTo(dy, 2);
};

describe('spacingRule', () => {
  it('keeps the walls of a board whose mask fills every cell, and drops a shaped one', () => {
    const full = { cols: 2, rows: 2, cells: Array<0 | 1>(4).fill(1) };
    expect(spacingRule(bin(), { ...BOARD, mask: full }).walls).not.toBeNull();
    const notched = { ...full, cells: [1, 1, 1, 0] as (0 | 1)[] };
    expect(spacingRule(bin(), { ...BOARD, mask: notched }).walls).toBeNull();
  });
});

describe('spacingField', () => {
  it('limits nothing when no cutout keeps apart', () => {
    const cutouts = [pocket('a'), pocket('b', { x: 45 })];
    expect(fieldFor(cutouts, bin({ ...KEEP, keepApart: false }))).toBeNull();
    expect(fieldFor(cutouts, bin())).not.toBeNull();
  });
});

describe('limitMove', () => {
  it('stops a move at the gap from a neighbour', () => {
    const field = fieldFor([pocket('a'), pocket('b', { x: 45 })]);
    expect(field).not.toBeNull();
    if (!field) return;
    expectAt(limitMove(field, START, { dx: 10, dy: 0 }), 3, 0);
    expectAt(limitMove(field, START, { dx: -5, dy: 0 }), -5, 0);
  });

  it('slides along the edge that blocks it', () => {
    const field = fieldFor([pocket('a'), pocket('b', { x: 45, depth: 60 })]);
    if (!field) throw new Error('expected a field');
    expectAt(limitMove(field, START, { dx: 10, dy: 10 }), 3, 10);
  });

  it('slides on past the corner of a neighbour once it clears', () => {
    const field = fieldFor([pocket('a'), pocket('b', { x: 45, y: 10, depth: 25 })]);
    if (!field) throw new Error('expected a field');
    expectAt(limitMove(field, START, { dx: 10, dy: 20 }), 10, 20);
  });

  it('walks a long move in steps, so it cannot jump through a thin neighbour', () => {
    const field = fieldFor([pocket('a'), pocket('b', { x: 45, width: 1 })]);
    if (!field) throw new Error('expected a field');
    expect(clearsSpacing(field, { dx: 40, dy: 0 })).toBe(true);
    expectAt(limitMove(field, START, { dx: 40, dy: 0 }), 3, 0);
  });

  it('lets a negative gap overlap a neighbour and pass the wall line by that much', () => {
    const field = fieldFor([pocket('a'), pocket('b', { x: 45 })], bin({ ...KEEP, gapMm: -2 }));
    if (!field) throw new Error('expected a field');
    expectAt(limitMove(field, START, { dx: 10, dy: 0 }), 7, 0);
    expectAt(limitMove(field, START, { dx: -30, dy: 0 }), -22, 0);
  });

  it('stops a negative gap at the allowed overlap where the overlap zone is narrower than a step', () => {
    const thin = { width: 2 };
    const cutouts = [pocket('a', thin), pocket('b', { ...thin, x: 25.25 })];
    const field = fieldFor(cutouts, bin({ ...KEEP, gapMm: -1.9 }));
    if (!field) throw new Error('expected a field');
    expect(limitMove(field, START, { dx: 10, dy: 0 }).dx).toBeCloseTo(5.15, 1);
  });

  it('measures a shaped group again when only some of its members move', () => {
    const shaped = { groupId: 'g', groupOp: 'intersect' } as const;
    const cutouts = [
      pocket('wide', { ...shaped, width: 40 }),
      pocket('narrow', shaped),
      pocket('c', { x: 45 }),
    ];
    const rule = spacingRule(bin(), BOARD);
    const narrow = spacingField(cutouts, new Set(['narrow']), rule);
    if (!narrow) throw new Error('expected a field');
    expectAt(limitMove(narrow, START, { dx: 10, dy: 0 }), 3, 0);
    const wide = spacingField(cutouts, new Set(['wide']), rule);
    if (!wide) throw new Error('expected a field');
    expectAt(limitMove(wide, START, { dx: 10, dy: 0 }), 10, 0);
  });

  it('carries the points of a path member along when it moves alone', () => {
    const corner = (x: number, y: number) => ({
      x,
      y,
      handleIn: null,
      handleOut: null,
      symmetric: false,
    });
    const path = [corner(20, 20), corner(40, 20), corner(40, 40), corner(20, 40)];
    const shaped = { groupId: 'g', groupOp: 'intersect' } as const;
    const cutouts = [
      pocket('wide', { ...shaped, width: 40 }),
      pocket('narrow', { ...shaped, shape: 'path', path }),
      pocket('c', { x: 45 }),
    ];
    const field = spacingField(cutouts, new Set(['narrow']), spacingRule(bin(), BOARD));
    if (!field) throw new Error('expected a field');
    expectAt(limitMove(field, START, { dx: 10, dy: 0 }), 3, 0);
  });

  it('keeps two reshaped groups apart from each other', () => {
    const first = { groupId: 'g1', groupOp: 'intersect' } as const;
    const second = { groupId: 'g2', groupOp: 'subtract' } as const;
    const cutouts = [
      pocket('wide', { ...first, width: 40 }),
      pocket('narrow', first),
      pocket('base', { ...second, x: 45, width: 40 }),
      pocket('notch', { ...second, x: 45 }),
    ];
    const moving = new Set(['narrow', 'notch']);
    const field = spacingField(cutouts, moving, spacingRule(bin(), BOARD));
    if (!field) throw new Error('expected a field');
    expectAt(limitMove(field, START, { dx: 10, dy: 0 }), 3, 0);
  });

  it('keeps a reshaped group apart from a cutout that moves whole', () => {
    const shaped = { groupId: 'g', groupOp: 'subtract' } as const;
    const cutouts = [
      pocket('base', { ...shaped, width: 40 }),
      pocket('notch', shaped),
      pocket('c', { x: 65 }),
    ];
    const field = spacingField(cutouts, new Set(['notch', 'c']), spacingRule(bin(), BOARD));
    if (!field) throw new Error('expected a field');
    expectAt(limitMove(field, START, { dx: -10, dy: 0 }), -3, 0);
  });

  it('stops at the gap from the wall on a rectangular board', () => {
    const field = fieldFor([pocket('a')]);
    if (!field) throw new Error('expected a field');
    expectAt(limitMove(field, START, { dx: -30, dy: 0 }), -18, 0);
  });

  it('lets a move leave a neighbour that already breaks the gap where it starts', () => {
    const field = fieldFor([pocket('a'), pocket('b', { x: 41 }), pocket('c', { x: 20, y: 45 })]);
    if (!field) throw new Error('expected a field');
    expectAt(limitMove(field, START, { dx: 0.5, dy: 0 }), 0.5, 0);
    expectAt(limitMove(field, START, { dx: 0, dy: 10 }), 0, 3);
  });

  // A typed position can leave a cutout a few microns inside the gap, which
  // the checks' slack forgives.
  it('slides along a neighbour that sits inside the checks slack where it starts', () => {
    const field = fieldFor([pocket('a'), pocket('b', { x: 41.997, y: 0, depth: 80 })]);
    if (!field) throw new Error('expected a field');
    expectAt(limitMove(field, START, { dx: 0, dy: 10 }), 0, 10);
    expectAt(limitMove(field, START, { dx: 5, dy: 0 }), 0, 0);
  });

  it('goes only where the gap is clear after a free move broke it', () => {
    const field = fieldFor([pocket('a'), pocket('b', { x: 45 })]);
    if (!field) throw new Error('expected a field');
    const inside = { dx: 4, dy: 0 };
    expect(clearsSpacing(field, inside)).toBe(false);
    expectAt(limitMove(field, inside, { dx: 4.5, dy: 0 }), 4, 0);
    expectAt(limitMove(field, inside, { dx: 0, dy: 0 }), 0, 0);
  });

  it('never limits a cutout that can overlap, or a pair in one group', () => {
    expect(fieldFor([pocket('a', { keepApart: false }), pocket('b', { x: 45 })])).toBeNull();
    const grouped = [pocket('a', { groupId: 'g' }), pocket('b', { x: 45, groupId: 'g' })];
    const field = fieldFor(grouped);
    if (!field) throw new Error('the walls still limit a grouped cutout');
    expectAt(limitMove(field, START, { dx: 10, dy: 0 }), 10, 0);
  });
});

describe('limitResize', () => {
  const A: Rect = { x: 20, y: 20, width: 20, depth: 20 };
  const east = resizeAnchor(A, 'e');
  const resizeFor = (cutouts: Cutout[], params = bin()) =>
    resizeField(cutouts, 'a', spacingRule(params, BOARD));
  const expectRect = (at: Rect, x: number, y: number, width: number, depth: number): void => {
    expect([at.x, at.y, at.width, at.depth].map((v) => Math.round(v * 100) / 100)).toEqual([
      x,
      y,
      width,
      depth,
    ]);
  };

  it('stops a side at the gap from a neighbour and from the wall', () => {
    const field = resizeFor([pocket('a'), pocket('b', { x: 45 })]);
    if (!field) throw new Error('expected a field');
    expectRect(limitResize(field, A, { ...A, width: 30 }, east), 20, 20, 23, 20);
    const west = resizeAnchor(A, 'w');
    expectRect(limitResize(field, A, west(40, 20), west), 2, 20, 38, 20);
  });

  it('lets the other side grow on, unless the aspect is held', () => {
    const field = resizeFor([pocket('a'), pocket('b', { x: 45, depth: 60 })]);
    if (!field) throw new Error('expected a field');
    const corner = resizeAnchor(A, 'ne');
    const to = corner(30, 30);
    expectRect(limitResize(field, A, to, corner), 20, 20, 23, 30);
    expectRect(limitResize(field, A, to, corner, true), 20, 20, 23, 23);
  });

  // Turned a quarter, the width grows toward -y and the depth toward +x.
  it('keeps the far edges of a turned cutout still as the other side slides on', () => {
    const tall = pocket('b', { x: 45, y: 0, depth: 80 });
    const field = resizeFor([pocket('a', { rotation: 90 }), tall]);
    if (!field) throw new Error('expected a field');
    const turned = resizeAnchor(A, 'ne', 90);
    expectRect(limitResize(field, A, turned(30, 30), turned), 16.5, 13.5, 30, 23);
  });

  it('grows along a neighbour that sits inside the checks slack where it starts', () => {
    const field = resizeFor([pocket('a'), pocket('b', { x: 41.997, y: 0, depth: 80 })]);
    if (!field) throw new Error('expected a field');
    expectRect(limitResize(field, A, { ...A, depth: 30 }, resizeAnchor(A, 'n')), 20, 20, 20, 30);
  });

  it('measures a path at the size it is resized to', () => {
    const corner = (x: number, y: number) => ({
      x,
      y,
      handleIn: null,
      handleOut: null,
      symmetric: false,
    });
    const path = [corner(20, 20), corner(40, 20), corner(40, 40), corner(20, 40)];
    const field = resizeFor([pocket('a', { shape: 'path', path }), pocket('b', { x: 45 })]);
    if (!field) throw new Error('expected a field');
    expectRect(limitResize(field, A, { ...A, width: 30 }, east), 20, 20, 23, 20);
  });

  it('lets a size grow on into a neighbour that already breaks the gap', () => {
    const field = resizeFor([pocket('a'), pocket('b', { x: 41 })]);
    if (!field) throw new Error('expected a field');
    expectRect(limitResize(field, A, { ...A, width: 25 }, east), 20, 20, 25, 20);
  });

  it('holds a cutout to the gap that only another member of its group breaks', () => {
    const cutouts = [
      pocket('a', { groupId: 'g' }),
      pocket('c', { y: 60, groupId: 'g' }),
      pocket('b', { x: 41.5, y: 55, width: 10, depth: 30 }),
    ];
    const field = resizeFor(cutouts);
    if (!field) throw new Error('expected a field');
    const top = limitResize(field, A, { ...A, depth: 40 }, resizeAnchor(A, 'n'));
    expect(top.depth).toBeCloseTo(55 - Math.sqrt(4 - 1.5 ** 2) - 20, 2);
  });
});
