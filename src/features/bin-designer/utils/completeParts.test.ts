import { describe, expect, it } from 'vitest';
import { migrateParams } from '../constants/paramMigration';
import { DEFAULT_TRAY_BOTTOM } from '../types/base';
import type { BinParams, Cutout } from '../types';
import { toStorable } from './storableParams';
import { expandCutoutArray } from '@/shared/utils/cutoutArray';

type Json = Record<string, unknown>;

const SIDES = { left: 4, right: 4, front: 4, back: 4 };
const TAPER = { profile: 'chamfer', bandHeight: 8, left: 3, right: 3, front: 3, back: 3 };
const angleDeg = { left: 5, right: 5, front: 5, back: 5 };
const DRAFT = { profile: 'draft', bandHeight: 0, left: 0, right: 0, front: 0, back: 0, angleDeg };

function without(part: object, path: string): Json {
  const [key, inner] = path.split('.');
  const rest = inner && { ...(part as Record<string, Json>)[key], [inner]: undefined };
  return JSON.parse(JSON.stringify({ ...part, [key]: rest })) as Json;
}

const open = (raw: Json): BinParams | undefined => toStorable(raw)?.params;
const withTaper = (taper: unknown) => open({ overhang: { ...SIDES, taper } });
const withTray = (style: string, trayBottom: unknown) => open({ base: { style, trayBottom } });
const withGrid = (customGrid: unknown) => open({ slotConfig: { customGrid } });

describe('a part of a design with a setting missing', () => {
  it.each(Object.keys(TAPER))('has a straight wall with no taper.%s', (key) => {
    expect(withTaper(without(TAPER, key))?.overhang).toStrictEqual(SIDES);
  });

  it.each(['bandHeight', ...Object.keys(SIDES)])('is the same draft with no %s', (key) => {
    const draft = withTaper(without(DRAFT, key));
    expect(draft?.overhang?.taper?.profile).toBe('draft');
    expect(draft).toEqual(withTaper(DRAFT));
  });

  it('is the same draft with only its angles', () => {
    expect(withTaper({ profile: 'draft', angleDeg })).toEqual(withTaper(DRAFT));
  });

  const TRAY_PATHS = Object.entries(DEFAULT_TRAY_BOTTOM).flatMap(([key, part]) => [
    key,
    ...(typeof part === 'object' ? Object.keys(part).map((inner) => `${key}.${inner}`) : []),
  ]);
  it.each([
    ...TRAY_PATHS.map((path) => without(DEFAULT_TRAY_BOTTOM, path)),
    { attachment: 'slide', retentionMagnet: { diameter: 6, depth: 2 } },
  ])('gives a later lid base the same tray: %j', (tray) => {
    const idle = withTray('standard', tray)?.base.trayBottom;
    expect(Object.keys(idle ?? {})).toEqual(
      expect.arrayContaining(Object.keys(DEFAULT_TRAY_BOTTOM))
    );
    const asLid = migrateParams({ base: { style: 'lid', trayBottom: tray } } as never);
    expect(withTray('lid', idle)).toEqual(asLid);
  });

  it.each(['cols', 'rows', 'cells'])('has one cell with no customGrid.%s', (key) => {
    const opened = withGrid(without({ cols: 2, rows: 1, cells: [0, 1] }, key));
    expect(opened?.slotConfig.customGrid).toEqual({ cols: 1, rows: 1, cells: [0] });
  });

  it.each(['x', 'y'])('has the default for an absent %s of a text offset', (key) => {
    const textStyle = { offset: without({ x: 2, y: 2 }, key) };
    const cutout = { id: 'a', shape: 'circle', x: 0, y: 0, width: 9, depth: 9, cutDepth: 3 };
    const label = { textStyle };
    const opened = open({ label, cutouts: [{ ...cutout, rotation: 0, textStyle }] });
    const parts = [opened?.label, ...(opened?.cutouts ?? [])];
    const offset = { x: 0, y: 0, ...textStyle.offset };
    expect(parts.map((part) => part?.textStyle?.offset)).toEqual([offset, offset]);
  });

  it.each([['8'], [null], [Infinity]])('is refused with a size of %j', (value) => {
    const taper = { ...TAPER, left: value };
    const designs = [
      ...[taper, without(taper, 'right'), value].map(withTaper),
      ...[value, { extraHeightMm: value }, { clickRails: value }].map((tray) =>
        withTray('standard', tray)
      ),
      ...[value, { cols: value }].map(withGrid),
    ];
    expect(designs).toEqual(designs.map(() => undefined));
  });
});

describe('a shape with a setting missing', () => {
  const place = (x: number, y: number) => ({
    x,
    y,
    handleIn: { dx: -1, dy: 0 },
    handleOut: { dx: 1, dy: 0 },
  });
  const SHAPE = {
    id: 'a',
    shape: 'path',
    x: 1,
    y: 1,
    width: 20,
    depth: 20,
    cutDepth: 3,
    scoopEdges: { left: true, right: true, front: true, back: true },
    array: { mode: 'grid', cols: 2, rows: 1, pitchX: 25, pitchY: 25 },
  };
  const INSERT = { id: 'a', shape: 'circle', x: 5, y: 5, width: 9, depth: 9, cutDepth: 3 };
  const LISTS = {
    cutouts: {
      put: (cutouts: Json[]) => ({ cutouts }),
      read: (params?: BinParams) => params?.cutouts,
    },
    raisedShapes: {
      put: (raisedShapes: Json[]) => ({ raisedShapes }),
      read: (params?: BinParams) => params?.raisedShapes,
    },
    'lid.cutouts': {
      put: (cutouts: Json[]) => ({ lid: { cutouts } }),
      read: (params?: BinParams) => params?.lid.cutouts,
    },
    inserts: {
      put: (inserts: Json[]) => ({ inserts }),
      read: (params?: BinParams) => params?.inserts,
    },
  };
  type List = keyof typeof LISTS;
  const openIn = (list: List, ...shapes: Json[]) => LISTS[list].read(open(LISTS[list].put(shapes)));
  const CUTS: List[] = ['cutouts', 'raisedShapes', 'lid.cutouts'];

  it.each(Object.keys(LISTS) as List[])(
    'has an id of its own in %s, the same each time',
    (list) => {
      const none = without(INSERT, 'id');
      const read = () => openIn(list, none, { ...none, id: 'shape-1' }, none);
      expect(read()?.map((one) => one.id)).toEqual(['shape-2', 'shape-1', 'shape-3']);
      expect(read()).toEqual(read());
    }
  );

  it('has no name of a group as its id', () => {
    const one = { ...SHAPE, shape: 'rectangle', groupId: null };
    const cutouts = [
      without(one, 'id'),
      { ...one, id: 'b', groupId: 'shape-1' },
      { ...one, id: 'c', groupId: 'shape-1', parentGroups: ['shape-2'] },
    ];
    expect(open({ cutouts })?.cutouts.map(({ id }) => id)).toEqual(['shape-3', 'b', 'c']);
  });

  it('has no id of a shape in another list', () => {
    const none = without(INSERT, 'id');
    const opened = open({ cutouts: [none], raisedShapes: [none], lid: { cutouts: [none] } });
    const lists = [opened?.cutouts, opened?.raisedShapes, opened?.lid.cutouts];
    expect(lists.map((list) => list?.map((one) => one.id))).toEqual([
      ['shape-1'],
      ['shape-2'],
      ['shape-3'],
    ]);
  });

  it.each(CUTS)('scoops no absent edge, and repeats as a grid, in %s', (list) => {
    for (const edge of Object.keys(SHAPE.scoopEdges)) {
      const [opened] = openIn(list, without(SHAPE, `scoopEdges.${edge}`)) ?? [];
      expect(opened).toMatchObject({ scoopEdges: { ...SHAPE.scoopEdges, [edge]: false } });
    }
    expect(openIn(list, without(SHAPE, 'array.mode'))).toMatchObject([{ array: SHAPE.array }]);
  });

  it.each(CUTS)('has a place for each copy of a repeat with a setting missing, in %s', (list) => {
    const box = { ...SHAPE, shape: 'rectangle', width: 10, groupId: null };
    const repeats = [
      { cols: 2, rows: 2 },
      { mode: 'staggered', cols: 2, rows: 2, pitchY: 30 },
      { mode: 'grid', cols: 1, rows: 3, pitchY: 30 },
      { mode: 'radial', count: 3, radius: 30 },
      { mode: 'radial', count: 3 },
    ];
    for (const array of repeats) {
      const [opened] = openIn(list, { ...box, array }) ?? [];
      const copies = expandCutoutArray(opened as Cutout);
      const places = copies.map(({ x, y }) => `${x.toFixed(3)} ${y.toFixed(3)}`);
      expect(new Set(places).size).toBe((array.cols ?? 1) * (array.rows ?? 1) * (array.count ?? 1));
      expect(places.join(' ')).not.toContain('NaN');
      expect(opened).toMatchObject({ array });
    }
  });

  it.each(CUTS)('is the box of a path that has a point with no place, in %s', (list) => {
    const path = [place(1, 1), place(20, 1), place(9, 20)];
    expect(openIn(list, { ...SHAPE, path })).toMatchObject([{ path }]);
    for (const at of ['x', 'y', 'handleIn.dx', 'handleIn.dy', 'handleOut.dx', 'handleOut.dy']) {
      const opened = openIn(list, { ...SHAPE, path: [...path, without(place(5, 5), at)] });
      expect(opened).toMatchObject([{ id: 'a', shape: 'path', width: 20 }]);
      expect(opened?.[0]).not.toHaveProperty('path');
    }
  });

  it('is a rectangle with no shape, where the builder cuts one', () => {
    const none = without(SHAPE, 'shape');
    expect(openIn('cutouts', none)).toMatchObject([{ id: 'a', shape: 'rectangle' }]);
    expect(openIn('lid.cutouts', none)).toMatchObject([{ id: 'a', shape: 'rectangle' }]);
    const raised = open({ width: 3, raisedShapes: [none] });
    expect(raised?.width).toBe(3);
    expect(raised?.raisedShapes).toBeUndefined();
  });

  it.each(
    Object.entries({
      id: 'shape-1',
      shape: 'rectangle',
      x: 0,
      y: 0,
      width: 20,
      depth: 20,
      cutDepth: 5,
    })
  )('is an insert with a default for an absent %s', (key, value) => {
    const [opened] = openIn('inserts', without(INSERT, key)) ?? [];
    expect(opened).toMatchObject({ ...without(INSERT, key), [key]: value });
  });

  it.each(Object.keys(LISTS) as List[])('is refused with a wrong value in %s', (list) => {
    expect(openIn(list, { ...INSERT, id: 5 })).toBeUndefined();
    expect(openIn(list, { ...INSERT, shape: 'wrong' })).toBeUndefined();
  });
});
