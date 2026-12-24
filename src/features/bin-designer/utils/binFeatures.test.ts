import { expect, it } from 'vitest';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants';
import { DEFAULT_FLOOR_PATTERN_CONFIG } from '@/features/bin-designer/types/floor';
import { useDesignerStore } from '@/features/bin-designer/store';
import type { BinParams, Cutout } from '@/shared/types/bin';
import { resolvePullTab } from '@/shared/utils/pullTabPlan';
import { resetAllStores } from '@/test/testUtils';
import { binFeatures } from './binFeatures';

const D = DEFAULT_BIN_PARAMS;
const t = (key: string): string => key;
const listed = (over: Partial<BinParams> = {}) =>
  binFeatures({ ...D, ...over }, t, {
    nozzleSizeMm: 0.4,
    shapeEditorOpen: false,
    hasTraySettings: true,
  });
const ids = (rows: readonly { readonly controlId: string }[]): string[] =>
  rows.map(({ controlId }) => controlId);
const grid = (cols: number, rows: number): BinParams['compartments'] => ({
  ...D.compartments,
  ...{ cols, rows, cells: Array.from({ length: cols * rows }, (_, i) => i) },
});

it('lists what a bin has, with its parts, and what it could have', () => {
  const { on, off } = listed({
    compartments: grid(2, 1),
    scoop: { ...D.scoop, enabled: true },
    label: { ...D.label, enabled: false },
  });
  const partsOf = Object.fromEntries(on.map(({ name, parts }) => [name, parts.length]));
  expect(partsOf).toMatchObject({
    'help.target.binDesigner.walls.title': 4,
    'assembledHeight.stackingLip': 1,
    'binDesigner.colors.dividers': 1,
    'binDesigner.fingerScoop': 1,
    'binDesigner.colors.base': 1,
  });
  expect(ids(on)).not.toContain('bd-label-tabs');
  expect(ids(off)).toEqual(expect.arrayContaining(['bd-label-tabs', 'bd-handles', 'bd-lid']));
  expect(ids(off)).not.toContain('bd-scoop');
});

it('lists compartments and dividers in the order that they are read', () => {
  // The first number is at the back, where the rows of the grid end.
  const { on } = listed({ compartments: grid(2, 2) });
  const keysOf = (id: string) => on.find((row) => row.id === id)?.parts.map(({ key }) => key);
  expect(keysOf('binDesigner.bento.dockTitle')).toEqual(
    [2, 3, 0, 1].map((n) => `compartment:${n}`)
  );
  const between = on
    .find((row) => row.id === 'binDesigner.colors.dividers')
    ?.parts.map((part) => (part.kind === 'divider' ? [...part.between].sort() : []));
  expect(between).toEqual([
    [2, 3],
    [0, 2],
    [1, 3],
    [0, 1],
  ]);
});

it('gives the reason of the panel for what the bin can not have', () => {
  const { off } = listed({ base: { ...D.base, stackingLip: false } });
  const lockOf = (id: string) => off.find(({ controlId }) => controlId === id)?.lock;
  expect(lockOf('bd-lid')).toBe('binDesigner.lid.requiresStackingLip');
  expect(lockOf('bd-top-rim')).toBeUndefined();
});

it('leaves out what the panel has no place for', () => {
  const solid = listed({ style: 'solid', base: { ...D.base, solid: true } });
  expect(ids([...solid.on, ...solid.off])).not.toContain('bd-label-tabs');
});

it('still lists the features of a slanted bin, which has no parts', () => {
  const { on } = listed({
    base: { ...D.base, stackingLip: false },
    slant: { angleDeg: 15, side: 'back' },
    scoop: { ...D.scoop, enabled: true },
  });
  expect(on.find(({ controlId }) => controlId === 'bd-scoop')?.parts).toEqual([]);
});

const names = (rows: readonly { readonly name: string }[]): string[] =>
  rows.map(({ name }) => name);
const DIVIDERS = 'binDesigner.colors.dividers';
const SLANTED: Partial<BinParams> = {
  base: { ...D.base, stackingLip: false },
  slant: { angleDeg: 15, side: 'back' },
};

it('lists the dividers and the cutouts of a slanted bin', () => {
  const divided = listed({ ...SLANTED, compartments: grid(2, 1) });
  expect(names(divided.on)).toEqual(
    expect.arrayContaining([DIVIDERS, 'binDesigner.bento.dockTitle'])
  );
  const pocket: Cutout = {
    ...{ id: 'a', shape: 'rectangle', x: 5, y: 5, width: 20, depth: 10, cutDepth: 5 },
    ...{ rotation: 0, cornerRadius: 0, label: '', groupId: null },
  };
  const solid = {
    ...SLANTED,
    style: 'solid' as const,
    base: { ...D.base, stackingLip: false, solid: true },
  };
  const board = 'binDesigner.cutoutEditor.boardCutouts';
  expect(names(listed({ ...solid, cutouts: [pocket] }).on)).toContain(board);
  expect(names(listed({ ...solid, cutouts: [{ ...pocket, hidden: true }] }).on)).not.toContain(
    board
  );
});

it.each(['flat', 'lid'] as const)('does not offer detachable feet on a %s base', (style) => {
  const { off } = listed({ base: { ...D.base, style } });
  expect(names(off)).not.toContain('binDesigner.detachableFeet');
});

it.each([
  ['a base without walls', { base: { ...D.base, tile: true } }],
  ['a spacer', { base: { ...D.base, spacer: true } }],
  ['a bin too small for two compartments', { width: 0.5, depth: 0.5, gridUnitMm: 20 }],
])('says why %s can not have dividers', (_, over: Partial<BinParams>) => {
  const row = listed(over).off.find(({ name }) => name === DIVIDERS);
  expect(row?.lock).toBeTruthy();
});

it('lists no walls for a base without them', () => {
  const walls = 'help.target.binDesigner.walls.title';
  expect(names(listed().on)).toContain(walls);
  expect(names(listed({ base: { ...D.base, tile: true } }).on)).not.toContain(walls);
});

it('divides a bin the way that has room for it', () => {
  resetAllStores();
  const params = { ...D, width: 0.5, depth: 2, gridUnitMm: 20 };
  useDesignerStore.setState({ params });
  const row = listed(params).off.find(({ name }) => name === DIVIDERS);
  expect(row?.lock).toBeUndefined();
  row?.add(useDesignerStore.getState());
  expect(useDesignerStore.getState().params.compartments).toMatchObject({ cols: 1, rows: 2 });
});

it('has no parts for a feature that is on but not built', () => {
  const cells = Array.from({ length: 24 }, (_, i): 0 | 1 => (i < 12 || i % 6 < 2 ? 1 : 0));
  const cellMask = { cols: 6, rows: 4, cells };
  const { on } = listed({
    ...{ width: 3, depth: 2, cellMask },
    scoop: { ...D.scoop, enabled: true },
  });
  expect(on.find(({ controlId }) => controlId === 'bd-scoop')).toMatchObject({
    lock: expect.any(String),
    parts: [],
  });
});

it('adds each feature that is offered, so that it is listed as on', () => {
  const offered = listed().off.filter(({ lock }) => lock === undefined);
  expect(offered.length).toBeGreaterThan(5);
  for (const { controlId, name, add } of offered) {
    resetAllStores();
    useDesignerStore.setState({ params: D });
    add(useDesignerStore.getState());
    const { on, off } = listed(useDesignerStore.getState().params);
    expect(
      on.map((row) => row.name),
      controlId
    ).toContain(name);
    expect(
      off.map((row) => row.name),
      controlId
    ).not.toContain(name);
  }
});

it('divides a compartment into ones with the same floor and color', () => {
  resetAllStores();
  const compartments = {
    ...grid(1, 1),
    ...{ floorRaises: [6], compartmentColors: ['#333333'], compartmentTexts: ['M3'] },
  };
  useDesignerStore.setState({ params: { ...D, compartments } });
  const row = listed({ compartments }).off.find(({ name }) => name === DIVIDERS);
  row?.add(useDesignerStore.getState());
  expect(useDesignerStore.getState().params.compartments).toMatchObject({
    ...{ cols: 2, rows: 1, cells: [0, 1] },
    ...{ floorRaises: [6, 6], compartmentColors: ['#333333', '#333333'] },
    compartmentTexts: ['M3', ''],
  });
});

it('has no part for a pull tab that handles take the place of', () => {
  const pullTab = { ...resolvePullTab(undefined), enabled: true };
  const tabOf = (over: Partial<BinParams>) =>
    listed({ pullTab, ...over }).on.find(({ controlId }) => controlId === 'bd-pull-tab');
  expect(tabOf({})?.parts).toHaveLength(1);
  expect(tabOf({ handles: { ...D.handles, enabled: true } })?.parts).toEqual([]);
});

it.each<[string, Partial<BinParams>]>([
  ['binDesigner.slideTray.title', { slide: { ...D.slide, enabled: true } }],
  ['binDesigner.knifeRest.title', { knifeRest: { enabled: true } }],
  ['binDesigner.interior.slotted.title', { style: 'slotted' }],
  ['binDesigner.base.screwHoles', { base: { ...D.base, style: 'screw' } }],
  ['help.target.binDesigner.wallStyle.title', { wallPattern: { ...D.wallPattern, enabled: true } }],
  [
    'help.target.binDesigner.floorPattern.title',
    { floorPattern: { ...DEFAULT_FLOOR_PATTERN_CONFIG, enabled: true } },
  ],
  ['help.target.binDesigner.wallText.title', { surfaceText: { walls: { front: 'M3' } } }],
  ['help.target.binDesigner.floorText.title', { surfaceText: { floorText: 'M3' } }],
])('lists %s only where the bin has it', (name, over) => {
  expect(names(listed(over).on)).toContain(name);
  const { on, off } = listed();
  expect(names([...on, ...off])).not.toContain(name);
});

it('lists what leads to a setting only while that is there', () => {
  const caption = { surfaceText: { lidText: 'Bolts' } };
  const lidText = 'help.target.binDesigner.lidText.title';
  expect(names(listed(caption).on)).not.toContain(lidText);
  expect(names(listed({ ...caption, lid: { ...D.lid, enabled: true } }).on)).toContain(lidText);
  const facts = { nozzleSizeMm: 0.4, shapeEditorOpen: false, hasTraySettings: false };
  const { on } = binFeatures({ ...D, slide: { ...D.slide, enabled: true } }, t, facts);
  expect(names(on)).not.toContain('binDesigner.slideTray.title');
});

it('has no part for handles that no wall gets', () => {
  const { front, back, left, right } = D.handles;
  const handles = {
    ...{ ...D.handles, enabled: true, interior: false },
    ...{ front: { ...front, enabled: false }, back: { ...back, enabled: false } },
    ...{ left: { ...left, enabled: false }, right: { ...right, enabled: false } },
  };
  const partsOf = (over: Partial<BinParams>) =>
    listed(over).on.find(({ controlId }) => controlId === 'bd-handles')?.parts;
  expect(partsOf({ handles })).toEqual([]);
  const interior = { ...handles, interior: true };
  expect(partsOf({ handles: interior })).toEqual([]);
  expect(partsOf({ handles: interior, compartments: grid(2, 1) })).toHaveLength(1);
  expect(
    partsOf({ handles: { ...handles, left: { ...handles.left, enabled: true } } })
  ).toHaveLength(1);
  const rear = { handles: { ...handles, back: { ...handles.back, enabled: true } } };
  const label = { ...D.label, enabled: true };
  expect(partsOf(rear)).toHaveLength(1);
  // The tabs are on the back wall, and slots for dividers take the walls that they are in.
  expect(partsOf({ ...rear, label })).toEqual([]);
  const y = { ...D.slotConfig.y, enabled: true };
  const slotted = { style: 'slotted', slotConfig: { ...D.slotConfig, y } } as const;
  expect(partsOf({ ...rear, ...slotted })).toEqual([]);
});

it('offers no dividers that would not be built', () => {
  const narrow = { width: 0.5, depth: 2, gridUnitMm: 20, wallThickness: 2.4 };
  const compartments = { ...grid(1, 1), thickness: 2.4 };
  const row = (over: Partial<BinParams>) => listed(over).off.find(({ name }) => name === DIVIDERS);
  expect(row({ ...narrow, compartments })?.lock).toBeDefined();
  expect(row({ compartments })?.lock).toBeUndefined();
});
