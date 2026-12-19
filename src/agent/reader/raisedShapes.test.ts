import { describe, expect, it } from 'vitest';
import { formatReadMyCutouts, readMyCutoutsData } from '@/agent/contract/cutoutReader';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import type { BinParams, Cutout } from '@/shared/types/bin';
import { raisedShapeMaxHeightMm } from '@/shared/utils/raisedShapes';
import { cutoutInterior } from '@/shared/utils/binDimensions';
import { readCutouts } from './cutouts';
import { readRaisedShapes } from './raisedShapes';
import { RAISED_SHAPES } from '@/agent/contract/raisedShapes';
import { RAISED_SHAPE_KINDS } from '@/features/bin-designer/types';

const ARRAY = {
  mode: 'grid',
  cols: 3,
  rows: 1,
  pitchX: 12,
  pitchY: 12,
  count: 1,
  radius: 0,
  startAngle: 0,
  rotateToCenter: false,
};

const guard = (value: unknown): value is Cutout =>
  typeof value === 'object' && value !== null && 'id' in value && 'shape' in value;

const post = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  shape: 'circle',
  x: 10,
  y: 12,
  width: 8,
  depth: 8,
  rotation: 0,
  cutDepth: 10,
  label: '',
  groupId: null,
  ...extra,
});

const hollow = (raisedShapes: unknown[], more: Partial<BinParams> = {}): BinParams => ({
  ...DEFAULT_BIN_PARAMS,
  raisedShapes: raisedShapes as Cutout[],
  ...more,
});

const solid = (raisedShapes: unknown[]): BinParams =>
  hollow(raisedShapes, {
    style: 'solid',
    base: { ...DEFAULT_BIN_PARAMS.base, solid: true },
  });

describe('readRaisedShapes', () => {
  it('takes the kinds that the bin designer stands as raised shapes', () => {
    expect([...RAISED_SHAPES]).toEqual([...RAISED_SHAPE_KINDS]);
  });

  it('says nothing of raised shapes for settings that the rules cannot read', () => {
    expect(readRaisedShapes({ cutouts: [] } as unknown as BinParams, guard)).toBeUndefined();
  });

  it('lists each raised shape with its height, its rounds and its group', () => {
    const data = readRaisedShapes(
      hollow([
        post('p1', { scoopRadiusW: 2, chamferWidth: 1, rotation: -90 }),
        post('p2', { shape: 'rectangle', groupId: 'g1', groupOp: 'subtract', hidden: true }),
      ]),
      guard
    );
    expect(data).toMatchObject({ stand: true, total: 2 });
    expect(data?.shapes).toEqual([
      {
        id: 'p1',
        shape: 'circle',
        x: 10,
        y: 12,
        width: 8,
        depth: 8,
        rotation: 270,
        height: 10,
        heightMin: null,
        floor: 0,
        topRound: 2,
        flare: 1,
        hidden: false,
        group: null,
        groupOp: null,
        front: false,
        repeat: null,
      },
      expect.objectContaining({ id: 'p2', group: 'g1', groupOp: 'subtract', hidden: true }),
    ]);
  });

  it('gives a height past the ceiling as the worker builds it, at the ceiling', () => {
    const params = hollow([post('tall', { cutDepth: 999 })]);
    const most = raisedShapeMaxHeightMm(params);
    expect(most).toBeGreaterThan(0);
    expect(readRaisedShapes(params, guard)?.shapes[0].height).toBe(most);
  });

  it('lists each copy of a repeat under the id of its shape', () => {
    const array = {
      mode: 'grid',
      cols: 3,
      rows: 1,
      pitchX: 12,
      pitchY: 12,
      count: 1,
      radius: 0,
      startAngle: 0,
      rotateToCenter: false,
    };
    const data = readRaisedShapes(hollow([post('row', { array })]), guard);
    expect(data?.total).toBe(3);
    expect(data?.shapes.map((s) => [s.id, s.repeat])).toEqual([
      ['row', { index: 1, of: 3 }],
      ['row', { index: 2, of: 3 }],
      ['row', { index: 3, of: 3 }],
    ]);
  });

  it('says that a solid bin stands none of the shapes it stores, and leaves out a bin with none', () => {
    expect(readRaisedShapes(solid([post('p1')]), guard)).toMatchObject({ stand: false, total: 1 });
    expect(readRaisedShapes(solid([]), guard)).toBeUndefined();
    expect(readRaisedShapes(hollow([]), guard)).toMatchObject({ stand: true, total: 0 });
  });

  it('reads a damaged record and skips a kind that cannot stand', () => {
    const data = readRaisedShapes(
      hollow([
        post('loose', { groupId: undefined, array: { mode: 'grid', cols: Number.NaN } }),
        post('caption', { shape: 'text' }),
      ]),
      guard
    );
    expect(data?.shapes.map((s) => [s.id, s.group])).toEqual([['loose', null]]);
  });

  it('names the shape that carves a subtract group, which the worker picks by z-index', () => {
    const pair = (top: number, base: number) =>
      readRaisedShapes(
        hollow([
          post('top', { groupId: 'g', groupOp: 'subtract', zIndex: top, width: 4, depth: 4 }),
          post('base', { groupId: 'g', groupOp: 'subtract', zIndex: base, width: 12, depth: 12 }),
        ]),
        guard
      )?.shapes.map((s) => [s.id, s.front]);
    expect(pair(2, 1)).toEqual([
      ['top', true],
      ['base', false],
    ]);
    expect(pair(1, 2)).toEqual([
      ['top', false],
      ['base', true],
    ]);
  });

  it('gives the top round and the flare that build, not the stored sizes', () => {
    const data = readRaisedShapes(
      hollow([
        post('square', {
          shape: 'rectangle',
          scoopRadiusW: 3,
          scoopRadiusD: 3,
          scoopEdges: { left: false, right: false, front: false, back: false },
        }),
        // An 8 mm circle holds a round under half its width.
        post('wide', { scoopRadiusW: 6 }),
        // A flare leaves 0.2 mm of straight wall below the top.
        post('short', { cutDepth: 4, chamferWidth: 9 }),
        post('carved', { groupId: 'g', groupOp: 'subtract', scoopRadiusW: 2 }),
        post('carver', { groupId: 'g', groupOp: 'subtract', x: 30, scoopRadiusW: 2 }),
      ]),
      guard
    );
    const by = new Map(data?.shapes.map((s) => [s.id, s]));
    expect(by.get('square')?.topRound).toBe(0);
    expect(by.get('wide')?.topRound).toBeCloseTo(3.99, 5);
    expect(by.get('short')?.flare).toBeCloseTo(3.8, 5);
    expect(by.get('carved')?.topRound).toBe(0);
    expect(by.get('carver')?.topRound).toBe(0);
  });

  it('gives a hidden shape its stored height, which no room holds', () => {
    const data = readRaisedShapes(hollow([post('stored', { hidden: true, cutDepth: 999 })]), guard);
    expect(data?.shapes[0]).toMatchObject({ hidden: true, height: 999 });
  });

  it('gives a round flare its width at the floor, as the entry profile builds it', () => {
    // A quarter circle of 1.2 mm, cut 0.2 mm above its foot, is about 0.54 mm wide.
    const data = readRaisedShapes(
      hollow([post('cove', { chamferWidth: 1, entryProfile: 'round' })]),
      guard
    );
    expect(data?.shapes[0].flare).toBeCloseTo(0.55, 1);
  });

  it('rounds only the shortest shapes of a union group, and keeps their edge flags', () => {
    const sharp = { left: false, right: false, front: false, back: false };
    const data = readRaisedShapes(
      hollow([
        post('tall', { groupId: 'g', scoopRadiusW: 2 }),
        post('short', { groupId: 'g', x: 30, cutDepth: 6, scoopRadiusW: 2 }),
        post('flat', {
          groupId: 'g',
          shape: 'rectangle',
          x: 50,
          cutDepth: 6,
          scoopRadiusW: 2,
          scoopRadiusD: 2,
          scoopEdges: sharp,
        }),
      ]),
      guard
    );
    const by = new Map(data?.shapes.map((s) => [s.id, s.topRound]));
    expect([by.get('tall'), by.get('short'), by.get('flat')]).toEqual([0, 2, 0]);
  });

  it('reads a shape with no width as building nothing', () => {
    const data = readRaisedShapes(hollow([post('thin', { width: 0 })]), guard);
    expect(data?.shapes[0]).toMatchObject({ width: 0, height: 0 });
  });

  it('lists each stored shape by its id before the later copies of a long repeat', () => {
    const big = { ...ARRAY, cols: 10, rows: 10, pitchX: 9, pitchY: 9 };
    const data = readRaisedShapes(
      hollow([post('big', { array: big }), post('late', { x: 40 })]),
      guard
    );
    const ids = data?.shapes.map((s) => s.id) ?? [];
    expect(data?.total).toBe(101);
    expect(ids).toHaveLength(64);
    expect(ids).toContain('late');
    expect(ids.indexOf('late')).toBe(63);
  });

  it('repeats a whole group when one member carries the repeat, as the worker does', () => {
    const data = readRaisedShapes(
      hollow([post('a', { groupId: 'g', array: ARRAY }), post('b', { groupId: 'g', x: 20 })]),
      guard
    );
    expect(data?.total).toBe(6);
    expect(data?.shapes.map((s) => [s.id, s.x, s.repeat?.index])).toEqual([
      ['a', 10, 1],
      ['b', 20, 1],
      ['a', 22, 2],
      ['b', 32, 2],
      ['a', 34, 3],
      ['b', 44, 3],
    ]);
  });

  it('repeats no group whose members disagree on the repeat', () => {
    const data = readRaisedShapes(
      hollow([
        post('a', { groupId: 'g', array: ARRAY }),
        post('b', { groupId: 'g', x: 20, array: { ...ARRAY, cols: 2 } }),
      ]),
      guard
    );
    expect(data?.shapes.map((s) => [s.id, s.repeat])).toEqual([
      ['a', null],
      ['b', null],
    ]);
  });
});

describe('raised shapes on raised compartment floors', () => {
  // Two compartments side by side, the left floor raised 5 mm.
  const twoCells = (raisedShapes: unknown[]): BinParams =>
    hollow(raisedShapes, {
      compartments: {
        ...DEFAULT_BIN_PARAMS.compartments,
        cols: 2,
        rows: 1,
        cells: [0, 1],
        thickness: 1.2,
        floorRaises: [5, null],
      },
    });
  const room = raisedShapeMaxHeightMm(twoCells([]));
  const { innerW } = cutoutInterior(twoCells([]));

  it('stands a post on the raised floor under it, with that much less room above it', () => {
    const data = readRaisedShapes(
      twoCells([
        post('left', { x: 2, cutDepth: 999 }),
        post('right', { x: innerW - 10, cutDepth: 999 }),
      ]),
      guard
    );
    const [left, right] = data?.shapes ?? [];
    expect([left.floor, left.heightMin]).toEqual([5, null]);
    expect(left.height).toBeCloseTo(room - 5, 5);
    expect([right.floor, right.heightMin]).toEqual([0, null]);
    expect(right.height).toBeCloseTo(room, 5);
  });

  it('gives the most and the least height of a group over floors of different heights', () => {
    const data = readRaisedShapes(
      twoCells([
        post('left', { x: 2, cutDepth: 999, groupId: 'g' }),
        post('right', { x: innerW - 10, cutDepth: 999, groupId: 'g' }),
      ]),
      guard
    );
    for (const shape of data?.shapes ?? []) {
      expect(shape.floor).toBeNull();
      expect(shape.height).toBeCloseTo(room, 5);
      expect(shape.heightMin).toBeCloseTo(room - 5, 5);
    }
    expect(data?.shapes).toHaveLength(2);
  });

  it('says the floor that a post stands on, and the heights of a group over two floors', () => {
    const params = twoCells([
      post('left', { x: 2, cutDepth: 6 }),
      post('a', { x: 2, cutDepth: 999, groupId: 'g' }),
      post('b', { x: innerW - 10, cutDepth: 999, groupId: 'g' }),
    ]);
    const board = { width: innerW, depth: 40, shaped: false, solid: false };
    const text = formatReadMyCutouts(readCutouts({ id: 'd1', name: 'Tray', params, board }));
    const n = (value: number): string => String(Math.round(value * 100) / 100);
    expect(text).toContain(
      '- id "left": circle 8 x 8 mm at x 2, y 12, 6 mm tall, on a compartment floor raised 5 mm.'
    );
    expect(text).toContain(
      `- id "a": circle 8 x 8 mm at x 2, y 12, ${n(room - 5)} to ${n(room)} mm tall, over compartment floors of different heights, in group "g" (union).`
    );
  });

  it('stands posts on the bin floor of a custom footprint, where no raised floor builds', () => {
    // The default 2 x 2 bin in half cells, with its back right corner cut away.
    const cells = Array.from({ length: 16 }, (_, i): 0 | 1 => (i === 15 ? 0 : 1));
    const params: BinParams = {
      ...twoCells([post('left', { x: 2, cutDepth: 999 })]),
      cellMask: { cols: 4, rows: 4, cells },
    };
    const [left] = readRaisedShapes(params, guard)?.shapes ?? [];
    expect(left.floor).toBe(0);
    expect(left.height).toBeCloseTo(room, 5);
  });

  it('leaves out raised shapes that it cannot read, and still reads the pockets', () => {
    const torn = post('torn', { shape: 'path', path: [null, { x: 4, y: 4 }, { x: 8, y: 2 }] });
    expect(
      readCutouts({
        id: 'd1',
        name: 'Tray',
        params: twoCells([torn]),
        board: { width: innerW, depth: 40, shaped: false, solid: false },
      })
    ).toEqual({ cutouts: null, missing: 'notSolid' });
  });

  it('keeps a short post at its own height on a raised floor', () => {
    const data = readRaisedShapes(twoCells([post('left', { x: 2, cutDepth: 6 })]), guard);
    expect(data?.shapes[0]).toMatchObject({ height: 6, floor: 5, heightMin: null });
  });
});

describe('read_my_cutouts with raised shapes', () => {
  const board = { width: 81.5, depth: 39.5, shaped: false, solid: false };

  it('reads the raised shapes of a hollow bin, after the line that it cuts no pockets', () => {
    const data = readCutouts({
      id: 'd1',
      name: 'Peg tray',
      params: hollow([post('p1', { chamferWidth: 1 })]),
      board,
    });
    expect(readMyCutoutsData.safeParse(data).success).toBe(true);
    const text = formatReadMyCutouts(data);
    expect(text).toContain('not a solid bin');
    expect(text).toContain('Raised shapes stand on the floor of this bin, up to');
    expect(text).toContain(
      '- id "p1": circle 8 x 8 mm at x 10, y 12, 10 mm tall, root flare 1 mm.'
    );
  });

  it('keeps a long read of raised shapes under the byte budget, and still counts them all', () => {
    const many = Array.from({ length: 64 }, (_, i) =>
      post(`${'工'.repeat(60)}${String(i).padStart(4, '0')}`, { groupId: '具'.repeat(64) })
    );
    const data = readCutouts({ id: 'd1', name: 'Pegs', params: hollow(many), board });
    expect(new TextEncoder().encode(JSON.stringify(data)).length).toBeLessThanOrEqual(30_000);
    expect(data.raised?.total).toBe(64);
    expect(readMyCutoutsData.safeParse(data).success).toBe(true);
  });

  it('names the shape that carves a subtract group in the read', () => {
    const params = hollow([
      post('top', { groupId: 'g', groupOp: 'subtract', zIndex: 2, width: 4, depth: 4 }),
      post('base', { groupId: 'g', groupOp: 'subtract', width: 12, depth: 12 }),
    ]);
    const text = formatReadMyCutouts(readCutouts({ id: 'd1', name: 'Tray', params, board }));
    expect(text).toContain(
      '- id "top": circle 4 x 4 mm at x 10, y 12, 10 mm tall, in group "g" (subtract), the shape that carves the others away, so it builds nothing itself.'
    );
    expect(text).toContain(
      '- id "base": circle 12 x 12 mm at x 10, y 12, 10 mm tall, in group "g" (subtract).'
    );
  });

  it('leaves out raised shapes whose group has an operation the worker cannot build', () => {
    const params = {
      ...solid([post('odd', { groupId: 'g', groupOp: 'bad' })]),
      cutouts: [post('slot', { shape: 'rectangle' }) as Cutout],
    };
    const data = readCutouts({ id: 'd1', name: 'Tray', params, board: { ...board, solid: true } });
    expect(readMyCutoutsData.safeParse(data).success).toBe(true);
    expect(data.raised).toBeUndefined();
    expect(data.cutouts?.total).toBe(1);
  });

  it('says that a solid bin builds none of its stored raised shapes', () => {
    const data = readCutouts({
      id: 'd1',
      name: 'Tray',
      params: solid([post('p1')]),
      board: { ...board, solid: true },
    });
    expect(formatReadMyCutouts(data)).toContain(
      'The design stores 1 raised shape, but this bin builds none'
    );
    expect(formatReadMyCutouts(data)).toContain(
      'read_my_design gives the style, the base and the floor pattern.'
    );
  });
});
