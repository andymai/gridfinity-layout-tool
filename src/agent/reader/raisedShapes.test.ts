import { describe, expect, it } from 'vitest';
import { formatReadMyCutouts, readMyCutoutsData } from '@/agent/contract/cutoutReader';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import type { BinParams, Cutout } from '@/shared/types/bin';
import { raisedShapeMaxHeightMm } from '@/shared/utils/raisedShapes';
import { readCutouts } from './cutouts';
import { readRaisedShapes } from './raisedShapes';
import { RAISED_SHAPES } from '@/agent/contract/raisedShapes';
import { RAISED_SHAPE_KINDS } from '@/features/bin-designer/types';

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
        topRound: 2,
        flare: 1,
        hidden: false,
        group: null,
        groupOp: null,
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
  });
});
