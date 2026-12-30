// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import type { BinParams, Cutout, CutoutSpacing } from '@/features/bin-designer/types';
import { expandCutoutArray } from '@/shared/utils/cutoutArray';
import { entryChamferWidth } from '@/shared/utils/cutoutFit';
import { checkSpacing, keepsApart, limitsPair, signedGap, wallGap } from './cutoutSpacing';
import { boxOf, type Pt } from './ringDistance';

const FLAT = {
  ...DEFAULT_BIN_PARAMS.base,
  style: 'flat',
  solid: true,
  stackingLip: false,
} as const;
const BOARD = { width: 80, depth: 80 };
const KEEP: CutoutSpacing = { keepApart: true, gapMm: 2, measureFrom: 'hole' };

function bin(spacing?: CutoutSpacing): BinParams {
  return {
    ...DEFAULT_BIN_PARAMS,
    style: 'solid',
    base: FLAT,
    wallThickness: 1.2,
    cutoutConfig: { ...DEFAULT_BIN_PARAMS.cutoutConfig, ...(spacing ? { spacing } : {}) },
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

/** Two pockets side by side along X, `gap` mm apart. */
const pair = (gap: number, a: Partial<Cutout> = {}, b: Partial<Cutout> = {}) => [
  pocket('a', a),
  pocket('b', { x: 40 + gap, ...b }),
];

const square = (x: number, y: number, size: number): Pt[] => [
  { x, y },
  { x: x + size, y },
  { x: x + size, y: y + size },
  { x, y: y + size },
];

describe('keepsApart', () => {
  it('lets a cutout override the bin, and never holds a caption apart', () => {
    expect(keepsApart(pocket('a'), KEEP)).toBe(true);
    expect(keepsApart(pocket('a', { keepApart: false }), KEEP)).toBe(false);
    expect(keepsApart(pocket('a', { keepApart: true }), { ...KEEP, keepApart: false })).toBe(true);
    expect(keepsApart(pocket('a', { shape: 'text', keepApart: true }), KEEP)).toBe(false);
  });
});

describe('limitsPair', () => {
  const off = { ...KEEP, keepApart: false };

  it('limits a pair when one side keeps apart and neither may overlap', () => {
    expect(limitsPair(pocket('a', { keepApart: true }), pocket('b'), off)).toBe(true);
    expect(limitsPair(pocket('a'), pocket('b'), off)).toBe(false);
    expect(limitsPair(pocket('a'), pocket('b', { keepApart: false }), KEEP)).toBe(false);
  });

  it('never limits cutouts that share a group or a container', () => {
    expect(limitsPair(pocket('a', { groupId: 'g' }), pocket('b', { groupId: 'g' }), KEEP)).toBe(
      false
    );
    expect(
      limitsPair(
        pocket('a', { parentGroups: ['box'] }),
        pocket('b', { groupId: 'g', parentGroups: ['box'] }),
        KEEP
      )
    ).toBe(false);
    expect(limitsPair(pocket('a', { groupId: 'g' }), pocket('b', { groupId: 'h' }), KEEP)).toBe(
      true
    );
  });
});

describe('signedGap', () => {
  const measure = (a: Pt[], b: Pt[]): number => signedGap([a], boxOf([a]), [b], boxOf([b]), 5);

  it('reads the gap between outlines apart, and how far they overlap once they do', () => {
    expect(measure(square(0, 0, 10), square(13, 0, 10))).toBeCloseTo(3);
    expect(measure(square(0, 0, 20), square(17, 0, 20))).toBeCloseTo(-3);
  });

  it('reads an outline inside another as overlapping by its own width', () => {
    expect(measure(square(0, 0, 20), square(4, 5, 8))).toBeCloseTo(-8);
  });
});

describe('wallGap', () => {
  it('measures a straight run to the nearest wall', () => {
    expect(wallGap([square(1, 30, 10)], 80, 80, 4)).toBeCloseTo(1);
    expect(wallGap([square(-0.5, 30, 10)], 80, 80, 4)).toBeCloseTo(-0.5);
  });

  it('measures a corner to the rounded wall, not to the square one', () => {
    expect(wallGap([square(1, 1, 10)], 80, 80, 4)).toBeCloseTo(4 - Math.hypot(3, 3));
  });
});

describe('checkSpacing', () => {
  it('finds nothing when no cutout keeps apart', () => {
    expect(checkSpacing(pair(0.5), bin(), BOARD)).toEqual([]);
    expect(checkSpacing(pair(0.5), bin({ ...KEEP, keepApart: false }), BOARD)).toEqual([]);
  });

  it('flags a kept-apart pair closer than the gap, and passes one at the gap', () => {
    const [issue, ...rest] = checkSpacing(pair(1), bin(KEEP), BOARD);
    expect(rest).toEqual([]);
    expect(issue).toMatchObject({ kind: 'apart', ids: ['a', 'b'] });
    expect(issue.mm).toBeCloseTo(1);
    expect(checkSpacing(pair(2), bin(KEEP), BOARD)).toEqual([]);
  });

  it('keeps one cutout apart from every neighbour when only it is set to', () => {
    const off = bin({ ...KEEP, keepApart: false });
    expect(checkSpacing(pair(1, { keepApart: true }), off, BOARD)).toHaveLength(1);
    expect(checkSpacing(pair(1, {}, { keepApart: false }), bin(KEEP), BOARD)).toEqual([]);
  });

  it('measures from the entry edge for the feature edge, and from the hole for the hole edge', () => {
    const fit = { chamferWidth: 1 };
    const flare = entryChamferWidth({ ...pocket('a', fit), cutDepth: 5 });
    const cutouts = pair(3, fit, fit);
    expect(checkSpacing(cutouts, bin(KEEP), BOARD)).toEqual([]);
    const [issue] = checkSpacing(cutouts, bin({ ...KEEP, measureFrom: 'feature' }), BOARD);
    expect(issue.mm).toBeCloseTo(3 - 2 * flare);
  });

  it('lets a negative gap overlap that far, and flags a deeper overlap', () => {
    const overlap = bin({ ...KEEP, gapMm: -2 });
    expect(checkSpacing(pair(-1), overlap, BOARD)).toEqual([]);
    const [issue] = checkSpacing(pair(-3), overlap, BOARD);
    expect(issue.kind).toBe('apart');
    expect(issue.mm).toBeCloseTo(-3);
  });

  it('flags a cutout pasted on top of its twin by the full width of the twin', () => {
    const twins = [pocket('a'), pocket('b', { x: 20.5 })];
    const [issue] = checkSpacing(twins, bin({ ...KEEP, gapMm: -5 }), BOARD);
    expect(issue.kind).toBe('apart');
    expect(issue.mm).toBeCloseTo(-19.5, 1);
  });

  it('reads the copies of two repeats as it reads each pair of them alone', () => {
    const array = { mode: 'radial', count: 6, radius: 12, startAngle: 0, rotateToCenter: true };
    const bar = { width: 9, depth: 4, array: array as Cutout['array'] };
    const rings = [pocket('a', bar), pocket('b', { ...bar, x: 24, rotation: 20 })];
    const [as, bs] = rings.map((ring) =>
      expandCutoutArray(ring).map((copy) => ({ ...copy, id: ring.id, array: undefined }))
    );
    const alone = as.flatMap((a) =>
      bs.flatMap((b) => checkSpacing([a, b], bin(KEEP), BOARD).filter((i) => i.kind === 'apart'))
    );
    expect(alone.length).toBeGreaterThan(1);
    const [issue] = checkSpacing(rings, bin(KEEP), BOARD);
    expect(issue.mm).toBeCloseTo(Math.min(...alone.map((one) => one.mm)), 6);
  });

  it('measures each pair of pockets alone when their ids join to the same text', () => {
    const round = { shape: 'circle' } as const;
    const pockets = [
      pocket('a', { ...round, x: 0, y: 0 }),
      pocket('b|c', { ...round, x: 18, y: 18 }),
      pocket('a|b', { x: 42, y: 0 }),
      pocket('c', { x: 60, y: 18 }),
    ];
    const issues = checkSpacing(pockets, bin(KEEP), BOARD).filter((i) => i.kind === 'apart');
    expect(issues.map((i) => i.ids)).toEqual([['a|b', 'c']]);
  });

  it('leaves a group, and the copies of one repeat, free to sit close', () => {
    expect(checkSpacing(pair(-3, { groupId: 'g' }, { groupId: 'g' }), bin(KEEP), BOARD)).toEqual(
      []
    );
    const repeat = pocket('a', {
      width: 10,
      array: {
        mode: 'grid',
        cols: 3,
        rows: 1,
        pitchX: 11,
        pitchY: 0,
        count: 3,
        radius: 0,
        startAngle: 0,
        rotateToCenter: false,
      },
    });
    expect(checkSpacing([repeat], bin(KEEP), BOARD)).toEqual([]);
  });

  it('flags a kept-apart cutout closer than the gap to a wall of a rectangular board only', () => {
    const near = [pocket('a', { x: 1, y: 30 })];
    const [issue] = checkSpacing(near, bin(KEEP), BOARD);
    expect(issue).toMatchObject({ kind: 'apartWall', ids: ['a'] });
    expect(issue.mm).toBeCloseTo(1);
    const full = { cols: 4, rows: 4, cells: Array<0 | 1>(16).fill(1) };
    const cellSize = { cellMmX: 20, cellMmY: 20 };
    expect(checkSpacing(near, bin(KEEP), { ...BOARD, mask: full, cellSize })).toHaveLength(1);
    const notched = { ...full, cells: full.cells.map((c, i) => (i === 15 ? 0 : c)) };
    expect(checkSpacing(near, bin(KEEP), { ...BOARD, mask: notched, cellSize })).toEqual([]);
  });

  it('measures a subtract group by the opening its members cut together', () => {
    const shaped = (b: number): Cutout[] => [
      pocket('base', { groupId: 'g', groupOp: 'subtract' }),
      pocket('notch', { x: 30, width: 10, groupId: 'g', groupOp: 'subtract' }),
      pocket('b', { x: b }),
    ];
    expect(checkSpacing(shaped(41), bin(KEEP), BOARD)).toEqual([]);
    const [issue] = checkSpacing(shaped(31), bin(KEEP), BOARD);
    expect(issue).toMatchObject({ kind: 'apart', ids: ['b', 'base'] });
    expect(issue.mm).toBeCloseTo(1);
  });

  it('holds a mesh whose file has not arrived apart by its footprint', () => {
    const cutouts = [pocket('a'), pocket('m', { shape: 'mesh', meshId: 'tool', x: 41 })];
    const [issue] = checkSpacing(cutouts, bin(KEEP), BOARD);
    expect(issue).toMatchObject({ kind: 'apart', ids: ['a', 'm'] });
    expect(issue.mm).toBeCloseTo(1);
  });

  it('never holds a caption apart', () => {
    const caption = pocket('t', { shape: 'text', x: 41, keepApart: true });
    expect(checkSpacing([pocket('a'), caption], bin(KEEP), BOARD)).toEqual([]);
  });
});
