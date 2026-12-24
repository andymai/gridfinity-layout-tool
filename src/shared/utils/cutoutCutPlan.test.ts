import { describe, it, expect } from 'vitest';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import type { BinParams } from '@/shared/types/bin';
import { MIXED_CUTOUTS, gridRepeat, testCutout } from '@/test/mixedCutouts';
import {
  buildableCutouts,
  cutToolDepth,
  groupCopyOffsets,
  planCutoutCuts,
  subtractFront,
  subtractOrder,
  unitCopies,
} from './cutoutCutPlan';
import type { CutoutCutUnit } from './cutoutCutPlan';

const PARAMS: BinParams = { ...DEFAULT_BIN_PARAMS, cutoutConfig: { topOffset: 0 } };
const MIXED = MIXED_CUTOUTS;
const cut = testCutout;
const grid = gridRepeat;

const ids = (unit: CutoutCutUnit): string[] =>
  unit.kind === 'single' ? [unit.cutout.id] : unit.members.map((m) => m.id);

describe('planCutoutCuts', () => {
  it('lists singles in list order, then each group at its first member, without the cutouts that cut nothing', () => {
    const plan = planCutoutCuts(MIXED, PARAMS, { through: true });
    expect(plan.map((u) => [u.kind, ids(u)])).toEqual([
      ['single', ['loose']],
      ['single', ['floored']],
      ['single', ['through']],
      ['group', ['b', 'c']],
      ['group', ['big', 'hole']],
    ]);
    expect(plan.map((u) => (u.kind === 'single' ? u.through : u.op))).toEqual([
      false,
      false,
      true,
      'union',
      'subtract',
    ]);
  });

  it('cuts a through cut as a pocket when the floor cannot open', () => {
    const plan = planCutoutCuts(MIXED, PARAMS, { through: false });
    expect(plan.find((u) => ids(u)[0] === 'through')).toMatchObject({ through: false });
  });

  it('takes the operation of the first member', () => {
    const [unit] = planCutoutCuts(
      [cut('a', { groupId: 'g', groupOp: 'intersect' }), cut('b', { groupId: 'g' })],
      PARAMS,
      { through: true }
    );
    expect(unit).toMatchObject({ kind: 'group', op: 'intersect' });
  });
});

describe('unitCopies', () => {
  const plan = planCutoutCuts(MIXED, PARAMS, { through: true });
  const unit = (id: string): CutoutCutUnit => {
    const found = plan.find((u) => ids(u).includes(id));
    if (!found) throw new Error(`no unit for ${id}`);
    return found;
  };
  const places = (u: CutoutCutUnit): number[][][] =>
    unitCopies(u).map((copy) => copy.map((c) => [c.x, c.y]));

  it("places each copy of a single cutout's repeat", () => {
    expect(places(unit('loose'))).toEqual([[[2, 2]], [[14, 2]]]);
  });

  it('moves every member of a group by the repeat that one member stores', () => {
    expect(places(unit('b'))).toEqual([
      [
        [30, 2],
        [34, 2],
      ],
      [
        [30, 14],
        [34, 14],
      ],
      [
        [30, 26],
        [34, 26],
      ],
    ]);
  });

  it('cuts a group once when its members store different repeats', () => {
    const [u] = planCutoutCuts(
      [
        cut('a', { groupId: 'g', array: grid(2, 1, 10, 0) }),
        cut('b', { groupId: 'g', array: grid(3, 1, 10, 0) }),
      ],
      PARAMS,
      { through: true }
    );
    expect(unitCopies(u)).toHaveLength(1);
    expect(groupCopyOffsets(u.kind === 'group' ? u.members : [])).toEqual([
      { dx: 0, dy: 0, isMaster: true, labelIndex: 0 },
    ]);
  });

  it("names each copy of a group member from the member's own label list, also with a blank", () => {
    const [u] = planCutoutCuts(
      [
        cut('bit', {
          groupId: 'g',
          label: 'Bit',
          array: { ...grid(3, 1, 12, 0), labels: ['T10', ''] },
        }),
        cut('ring', { groupId: 'g', x: 4, label: 'Ring' }),
      ],
      PARAMS,
      { through: true }
    );
    expect(unitCopies(u).map((copy) => copy.map((c) => c.label))).toEqual([
      ['T10', 'Ring'],
      ['', 'Ring'],
      ['Bit', 'Ring'],
    ]);
  });

  it("moves a path member's points with each copy of its group, under the copy's own id", () => {
    const point = (x: number, y: number) => ({
      x,
      y,
      handleIn: null,
      handleOut: null,
      symmetric: true,
    });
    const [u] = planCutoutCuts(
      [
        cut('box', { groupId: 'g', array: grid(2, 1, 30, 0) }),
        cut('outline', {
          shape: 'path',
          groupId: 'g',
          x: 10,
          y: 0,
          width: 10,
          depth: 10,
          path: [point(10, 0), point(20, 0), point(15, 10)],
          holes: [[point(14, 2), point(16, 2), point(15, 4)]],
        }),
      ],
      PARAMS,
      { through: true }
    );
    const copies = unitCopies(u);
    expect(copies.map((copy) => copy.map((c) => c.id))).toEqual([
      ['box::a0', 'outline::a0'],
      ['box::a1', 'outline::a1'],
    ]);
    const outline = copies[1][1];
    expect(outline.path?.map((p) => [p.x, p.y])).toEqual([
      [40, 0],
      [50, 0],
      [45, 10],
    ]);
    expect(outline.holes?.[0].map((p) => [p.x, p.y])).toEqual([
      [44, 2],
      [46, 2],
      [45, 4],
    ]);
  });
});

describe('subtract groups', () => {
  it('puts the highest z-index first, and the later member first on a tie', () => {
    expect(subtractOrder([{ zIndex: 0 }, { zIndex: 2 }, { zIndex: 1 }])).toEqual([1, 2, 0]);
    expect(subtractOrder([{}, {}, {}])).toEqual([2, 1, 0]);
  });

  it('carves the front member, and nothing when one member is left', () => {
    const plan = planCutoutCuts(MIXED, PARAMS, { through: true });
    const group = plan.find((u) => u.kind === 'group' && u.op === 'subtract');
    if (group?.kind !== 'group') throw new Error('no subtract group');
    expect(subtractFront(group)?.id).toBe('hole');

    const [alone] = planCutoutCuts(
      MIXED.map((c) => (c.id === 'hole' ? { ...c, hidden: true } : c)).filter(
        (c) => c.groupId === 'g2'
      ),
      PARAMS,
      { through: true }
    );
    if (alone.kind !== 'group') throw new Error('no subtract group');
    expect(subtractFront(alone)).toBeNull();
  });

  it('passes over a front member with no size, as the worker builds no shape for it', () => {
    const [u] = planCutoutCuts(
      [
        cut('base', { groupId: 'g', groupOp: 'subtract' }),
        cut('mid', { groupId: 'g', groupOp: 'subtract', zIndex: 1 }),
        cut('flat', { groupId: 'g', groupOp: 'subtract', zIndex: 2, width: 0 }),
      ],
      PARAMS,
      { through: true }
    );
    if (u.kind !== 'group') throw new Error('no subtract group');
    expect(subtractFront(u)?.id).toBe('mid');
  });
});

describe('cutToolDepth', () => {
  it('reaches the deeper side of a split, held to the fill surface', () => {
    const split = cut('s', {
      width: 20,
      depth: 10,
      cutDepth: 4,
      split: { a: { x: 0, y: -10 }, b: { x: 0, y: 10 }, cutDepth: 9 },
    });
    expect(cutToolDepth(split, 20)).toBe(9);
    expect(cutToolDepth(split, 6)).toBe(6);
    expect(cutToolDepth(cut('plain'), 20)).toBe(5);
  });

  it('keeps a leaning cutter at its full length past the fill surface', () => {
    expect(cutToolDepth(cut('l', { cutDepth: 30, leanDeg: 45 }), 20)).toBe(30);
  });
});

describe('buildableCutouts', () => {
  it('leaves out hidden cutouts and mesh imprints', () => {
    const params = {
      ...PARAMS,
      cutouts: [cut('a'), cut('b', { hidden: true }), cut('c', { shape: 'mesh' }), cut('d')],
    };
    expect(buildableCutouts(params).map((c) => c.id)).toEqual(['a', 'd']);
  });

  it('turns off the scoop of a through cut, which has no floor', () => {
    const scooped = { scoopRadiusW: 3, scoopRadiusD: 3 };
    const params = {
      ...PARAMS,
      cutouts: [cut('pocket', scooped), cut('through', { ...scooped, depthMode: 'through' })],
    };
    const [pocket, through] = buildableCutouts(params);
    expect(pocket?.scoopRadiusW).toBe(3);
    expect(through?.scoopRadiusW).toBeUndefined();
  });
});
