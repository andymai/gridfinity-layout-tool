import { describe, expect, it } from 'vitest';
import { DEFAULT_BIN_PARAMS } from '../constants/defaults';
import { DEFAULT_TRAY_BOTTOM } from '@/features/bin-designer/types';
import type { BinParams, Cutout } from '../types';
import { checkBinDesignMembers, pocketCopies } from './binDesignChecks';

const pocket = (id: string, x: number, groupId: string | null = null): Cutout => ({
  id,
  shape: 'rectangle',
  x,
  y: 2,
  width: 10,
  depth: 10,
  cutDepth: 5,
  rotation: 0,
  cornerRadius: 0,
  label: '',
  groupId,
});

const solid = (cutouts: Cutout[]): BinParams => ({
  ...DEFAULT_BIN_PARAMS,
  width: 2,
  depth: 2,
  style: 'solid',
  base: { ...DEFAULT_BIN_PARAMS.base, solid: true },
  cutouts,
});

describe('pocketCopies', () => {
  it('counts no pocket on a floor that is not solid, and each member of a group', () => {
    expect(pocketCopies({ ...solid([pocket('a', 2)]), base: DEFAULT_BIN_PARAMS.base })).toBe(0);
    expect(pocketCopies(solid([pocket('a', 2), pocket('b', 20, 'g'), pocket('c', 40, 'g')]))).toBe(
      3
    );
  });
});

describe('checkBinDesignMembers', () => {
  it('keeps the pocket ids of a finding', () => {
    const found = checkBinDesignMembers(solid([pocket('a', 2), pocket('b', 12.5)]), 256, 256);
    expect(found).toContainEqual({
      finding: expect.objectContaining({ code: 'pocketThinWall' }),
      members: [expect.objectContaining({ id: 'a' }), expect.objectContaining({ id: 'b' })],
    });
  });

  it('checks no pocket past the copies that the pocket checks run on', () => {
    const many = Array.from({ length: 401 }, (_, i) => pocket(`p${i}`, 2));
    const found = checkBinDesignMembers(solid(many), 256, 256);
    expect(found.filter((one) => one.finding.code.startsWith('pocket'))).toEqual([
      { finding: { code: 'pocketsTooMany', severity: 'warning' }, members: [] },
    ]);
  });
});

describe('the floor raises of a design', () => {
  const raised = (floorRaises: (number | null)[], over: Partial<BinParams> = {}): BinParams => ({
    ...DEFAULT_BIN_PARAMS,
    width: 2,
    depth: 1,
    height: 3,
    compartments: { cols: 2, rows: 1, cells: [0, 1], thickness: 1.2, floorRaises },
    ...over,
  });
  const base = (over: Partial<BinParams['base']>): Partial<BinParams> => ({
    base: { ...DEFAULT_BIN_PARAMS.base, ...over },
  });
  const cutShort = (params: BinParams) =>
    checkBinDesignMembers(params, 256, 256).filter(
      (one) => one.finding.code === 'floorRaiseCutShort'
    );
  const wholeRaise = [
    {
      finding: { code: 'floorRaiseCutShort', severity: 'warning', count: 1, mm: 15 },
      members: [{ id: '0', mm: -15 }],
    },
  ];

  it('names a floor raise that the build lowers', () => {
    expect(cutShort(raised([15, 0]))).toEqual([
      {
        finding: { code: 'floorRaiseCutShort', severity: 'warning', count: 1, mm: 4.7 },
        members: [{ id: '0', mm: expect.closeTo(-4.7, 6) }],
      },
    ]);
  });

  it('counts each lowered floor and gives the largest missing height', () => {
    const [found] = cutShort(raised([12, 15]));
    expect(found.finding).toMatchObject({ count: 2, mm: 4.7 });
    expect(found.members.map((member) => member.id)).toEqual(['0', '1']);
  });

  it('finds nothing for the highest raise that the slider offers', () => {
    expect(cutShort(raised([10, 0]))).toEqual([]);
  });

  it('finds nothing for a raise within the tolerance, or of a compartment that is gone', () => {
    expect(cutShort(raised([10.35, null, 15]))).toEqual([]);
  });

  it('measures a Flat base at its full wall height, with a base-only setting left on it', () => {
    const flat = base({ style: 'flat', tile: true });
    expect(cutShort(raised([5, 0], flat))).toEqual([]);
    expect(cutShort(raised([15, 0], flat))).toEqual([]);
    expect(cutShort(raised([20, 0], flat))).toEqual(
      cutShort(raised([20, 0], base({ style: 'flat' })))
    );
    expect(cutShort(raised([20, 0], flat))).toHaveLength(1);
  });

  it('names the whole raise on a custom shape', () => {
    const cellMask = { cols: 4, rows: 2, cells: [1, 1, 1, 1, 1, 1, 0, 0] as (0 | 1)[] };
    expect(cutShort(raised([15, 0], { cellMask }))).toEqual(wholeRaise);
  });

  it('names the whole raise beside a tilted divider', () => {
    const params = raised([15, 0]);
    const dividerOverrides = [{ compartmentA: 0, compartmentB: 1, offsetStart: 3, offsetEnd: -3 }];
    expect(
      cutShort({ ...params, compartments: { ...params.compartments, dividerOverrides } })
    ).toEqual(wholeRaise);
  });

  it.each([
    ['an open lightweight floor', base({ lightweight: true })],
    [
      'a Nesting base',
      base({ style: 'lid', trayBottom: { ...DEFAULT_TRAY_BOTTOM, floorAtBed: true } }),
    ],
  ])('names the whole raise on %s', (_name, over) => {
    expect(cutShort(raised([15, 0], over))).toEqual(wholeRaise);
  });

  it.each([
    ['a solid bin', { style: 'solid', ...base({ solid: true }) }],
    ['a slotted bin', { style: 'slotted' }],
    ['a base-only bin', base({ tile: true })],
  ] as [string, Partial<BinParams>][])(
    'finds nothing on %s, which builds no compartments',
    (_name, over) => {
      expect(cutShort(raised([15, 0], over))).toEqual([]);
    }
  );
});
