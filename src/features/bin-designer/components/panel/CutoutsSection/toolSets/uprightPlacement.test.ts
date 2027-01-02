import { beforeEach, describe, expect, it } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { ok } from '@/core/result';
import { migrateParams } from '@/features/bin-designer/constants/paramMigration';
import { useDesignerStore } from '@/features/bin-designer/store/designer';
import type { BinParams, Cutout, ToolSetSpec } from '@/features/bin-designer/types';
import { TOOL_FAMILIES } from '@/shared/toolSets/catalog';
import { binDimensions, cutoutInterior } from '@/shared/utils/binDimensions';
import { expandCutoutArray } from '@/shared/utils/cutoutArray';
import { binBoard } from '../packIntoBin';
import { checkPockets } from '../pocketChecks';
import { boxesOverlap, cutBoxes } from './planToolSetPlacement';
import { useToolSets } from './useToolSets';

const LEAST_WALL_MM = 1.2;

const spec: ToolSetSpec = {
  family: 'roundCell',
  units: 'metric',
  sizes: [],
  style: 'flat',
  clearanceMm: 0.4,
  labelSizeMm: 5,
  fingerChannel: false,
};
const times = (key: string, n: number): string[] => Array.from({ length: n }, () => key);
const batteries = (sizes: string[]): ToolSetSpec => ({ ...spec, sizes });
const drills = (units: 'metric' | 'sae', sizes: readonly string[]): ToolSetSpec => ({
  ...spec,
  family: 'drillBit',
  units,
  sizes: [...sizes],
});

const { metric, sae } = TOOL_FAMILIES.drillBit.presets;
const SPECS: [string, ToolSetSpec][] = [
  ['24 AA', batteries(times('AA', 24))],
  [
    '7 AAA, 5 AA, 3 C and 2 D',
    batteries([...times('AAA', 7), ...times('AA', 5), 'C', 'C', 'C', 'D', 'D']),
  ],
  ...metric.map((s): [string, ToolSetSpec] => [`${s.length} metric bits`, drills('metric', s)]),
  ...sae.map((s): [string, ToolSetSpec] => [`${s.length} inch bits`, drills('sae', s)]),
];
const FITS: [string, Partial<Pick<ToolSetSpec, 'labelSizeMm' | 'clearanceMm'>>][] = [
  ['as offered', {}],
  ['with no labels', { labelSizeMm: 0 }],
  ['with the widest clearance', { clearanceMm: 2 }],
];

interface Hole {
  readonly x: number;
  readonly y: number;
  /** At the top surface, where the clearance and the lead-in make it widest. */
  readonly r: number;
}

const params = (): BinParams => useDesignerStore.getState().params;

function holes(cutouts: readonly Cutout[]): Hole[] {
  return cutouts.flatMap(expandCutoutArray).flatMap((c) =>
    c.shape === 'circle'
      ? [
          {
            x: c.x + c.width / 2,
            y: c.y + c.depth / 2,
            r: (c.width + (c.clearance ?? 0)) / 2 + (c.chamferWidth ?? 0),
          },
        ]
      : []
  );
}

/** The least plastic between two holes, and between a hole and the inner face of the bin's wall. */
function leastWall(all: readonly Hole[], bin: BinParams): number {
  const { innerW, innerD } = cutoutInterior(bin);
  let least = Infinity;
  all.forEach((a, i) => {
    least = Math.min(least, a.x - a.r, a.y - a.r, innerW - a.x - a.r, innerD - a.y - a.r);
    for (const b of all.slice(i + 1)) {
      least = Math.min(least, Math.hypot(a.x - b.x, a.y - b.y) - a.r - b.r);
    }
  });
  return least;
}

function expectSound(count: number): void {
  const bin = params();
  const all = holes(bin.cutouts);
  expect(all).toHaveLength(count);
  expect(leastWall(all, bin)).toBeGreaterThanOrEqual(LEAST_WALL_MM);
  const fill = binDimensions(bin).wallHeight - bin.cutoutConfig.topOffset;
  for (const c of bin.cutouts) expect(c.cutDepth).toBeLessThanOrEqual(fill - 1);
  expect(checkPockets(bin.cutouts, bin, binBoard(bin))).toEqual([]);
}

function insert(next: ToolSetSpec): string {
  const { result } = renderHook(() => useToolSets());
  const before = Object.keys(params().cutoutToolSets ?? {});
  act(() => expect(result.current.insertSet(next)).toEqual(ok('added')));
  const added = Object.keys(params().cutoutToolSets ?? {}).find((id) => !before.includes(id));
  if (added === undefined) throw new Error('expected a set');
  return added;
}

const circle = (id: string, x: number, y: number, width: number): Cutout => ({
  id,
  shape: 'circle',
  x,
  y,
  width,
  depth: width,
  cutDepth: 5,
  rotation: 0,
  cornerRadius: 0,
  label: '',
  groupId: null,
  clearance: 0.4,
  chamferWidth: 0.8,
});

const pocket = (id: string, x: number, y: number, width: number, depth: number): Cutout => ({
  ...circle(id, x, y, width),
  shape: 'rectangle',
  depth,
  chamferWidth: 0,
});

const openWith = (width: number, depth: number, cutouts: Cutout[] = []): void => {
  useDesignerStore.getState().setParams({ width, depth, height: 6, cutouts });
};

/** No part of the set stands nearer to another pocket than a wall, both cut as wide as they get. */
function expectClear(setId: string): void {
  const inSet = (c: Cutout): boolean => c.parentGroups?.includes(setId) === true;
  const boxesOf = (list: Cutout[]) => cutBoxes(list, (c) => c.chamferWidth ?? 0);
  const others = boxesOf(params().cutouts.filter((c) => !inSet(c)));
  expect(others.length).toBeGreaterThan(0);
  for (const box of boxesOf(params().cutouts.filter(inSet))) {
    expect(others.filter((other) => boxesOverlap(box, other, LEAST_WALL_MM))).toEqual([]);
  }
}

describe('sets that stand upright', () => {
  beforeEach(() => {
    useDesignerStore.setState(useDesignerStore.getInitialState());
    useDesignerStore.getState().setParams({ style: 'solid' });
  });

  for (const [name, offered] of SPECS) {
    it.each(FITS)(`keeps the walls and the floor of ${name} %s`, (_fit, patch) => {
      insert({ ...offered, ...patch });
      expectSound(offered.sizes.length);
    });
  }

  it('raises a low bin and leaves a tall one', () => {
    insert(batteries(times('AA', 4)));
    expect(params().height).toBe(5);
    useDesignerStore.setState(useDesignerStore.getInitialState());
    useDesignerStore.getState().setParams({ style: 'solid', height: 9 });
    insert(batteries(times('AA', 4)));
    expect(params().height).toBe(9);
  });

  it('keeps a wide bin that holds the set in another layout', () => {
    useDesignerStore.getState().setParams({ width: 4, depth: 1 });
    insert(batteries(times('AA', 8)));
    expect(params()).toMatchObject({ width: 4, depth: 1 });
    expectSound(8);
  });

  it('keeps a bin longer than the bed that holds the set in one row', () => {
    openWith(8, 1);
    insert({ ...batteries(times('AA', 16)), labelSizeMm: 0 });
    expect(params()).toMatchObject({ width: 8, depth: 1 });
    expectSound(16);
  });

  it.each([
    ['a 50 mm grid', { gridUnitMm: 50 }, 8, 2],
    ['a 30 mm grid', { gridUnitMm: 30 }, 5, 4],
    ['a grid that is not square', { gridUnitMm: 42, gridUnitMmY: 22 }, 6, 4],
  ])('grows the bin no more than it must on %s', (_name, grid, count, cells) => {
    useDesignerStore.getState().setParams({ width: 1, depth: 1, height: 6, ...grid });
    insert(batteries(times('AA', count)));
    expect(params().width * params().depth).toBe(cells);
    expectSound(count);
  });

  it('keeps the wall beside a pocket that is already there', () => {
    useDesignerStore.getState().setParams({ cutouts: [circle('own', 3, 3, 30)] });
    insert(batteries(times('AA', 6)));
    expectSound(7);
  });

  describe('in a bin that has other pockets', () => {
    const mixed = batteries([...times('AAA', 8), ...times('AA', 8)]);

    it('keeps the bin when the floor behind a small circle is free', () => {
      openWith(4, 4, [circle('own', 7, 32, 21.5)]);
      const id = insert(mixed);
      expect(params()).toMatchObject({ width: 4, depth: 4, height: 6 });
      expectSound(17);
      expectClear(id);
    });

    const keys = TOOL_FAMILIES.hexKey.presets.metric.at(0) ?? [];
    const hexKeys: ToolSetSpec = { ...spec, family: 'hexKey', sizes: [...keys] };

    it('keeps the bin when the floor behind a hex key set is free', () => {
      openWith(4, 3);
      insert(hexKeys);
      useDesignerStore.getState().setParams({ depth: 4 });
      const id = insert(mixed);
      expect(params()).toMatchObject({ width: 4, depth: 4 });
      expectClear(id);
    });

    it('grows by one column when hex keys in the middle leave no strip wide enough', () => {
      openWith(4, 4);
      insert(hexKeys);
      const id = insert(mixed);
      expect(params()).toMatchObject({ width: 5, depth: 4 });
      expectClear(id);
    });

    it('goes behind a pocket that takes the whole front', () => {
      openWith(3, 3, [pocket('own', 3, 3, 117, 50)]);
      const id = insert(batteries(times('AA', 8)));
      expect(params()).toMatchObject({ width: 3, depth: 3 });
      expectSound(8);
      expectClear(id);
    });

    it('takes another layout when only that one fits the free strip', () => {
      const eight = batteries(times('AA', 8));
      openWith(1, 1);
      insert(eight);
      const alone = holes(params().cutouts);
      const rowsOf = (list: Hole[]): number => new Set(list.map((h) => h.y)).size;
      openWith(3, 3, [pocket('own', 3, 3, 117, 75)]);
      const id = insert(eight);
      expect(params()).toMatchObject({ width: 3, depth: 3 });
      expect(rowsOf(holes(params().cutouts))).toBeLessThan(rowsOf(alone));
      expectSound(8);
      expectClear(id);
    });

    it('grows a full bin by the fewest cells', () => {
      openWith(2, 4, [pocket('own', 3, 3, 75, 159)]);
      const id = insert(batteries(times('AA', 6)));
      expect(params()).toMatchObject({ width: 2, depth: 5 });
      expectSound(6);
      expectClear(id);
    });

    it('takes more cells before it grows a bin past the bed', () => {
      openWith(6, 2, [pocket('own', 3, 3, 243, 75)]);
      const id = insert(batteries(times('AA', 3)));
      expect(params()).toMatchObject({ width: 6, depth: 3 });
      expectSound(3);
      expectClear(id);
    });

    it('keeps the place of a set that an update leaves in its room', () => {
      openWith(4, 4, [circle('own', 7, 32, 21.5)]);
      const id = insert(mixed);
      const before = holes(params().cutouts);
      const { result } = renderHook(() => useToolSets());
      act(() => expect(result.current.rebuildSet(id, mixed)).toEqual(ok('updated')));
      expect(holes(params().cutouts)).toEqual(before);
    });
  });

  it('takes more cells before it grows a bin that fits the bed only at an angle', () => {
    openWith(1, 1);
    insert(drills('metric', metric.at(-1) ?? []));
    expect(Math.max(params().width, params().depth)).toBeLessThanOrEqual(6);
  });

  it('goes in the arm of a custom shape that has room for it', () => {
    openWith(3, 3);
    const cells = Array.from({ length: 36 }, (_, i) => (i % 6 < 2 || i < 12 ? 1 : 0));
    useDesignerStore.getState().setParams({ cellMask: { cols: 6, rows: 6, cells } });
    insert(batteries(times('AA', 4)));
    expect(params()).toMatchObject({ width: 3, depth: 3 });
    expectSound(4);
  });

  it('keeps the walls when an update makes the set larger', () => {
    const id = insert(batteries(times('AA', 4)));
    const { result } = renderHook(() => useToolSets());
    for (const n of [5, 6, 9, 13, 20]) {
      act(() =>
        expect(result.current.rebuildSet(id, batteries(times('AA', n)))).toEqual(ok('updated'))
      );
      expectSound(n);
    }
  });

  it('keeps the bin when the updated sizes fit it in another place', () => {
    const id = insert(batteries([...times('AAA', 8), ...times('AA', 24)]));
    const { width, depth } = params();
    const { result } = renderHook(() => useToolSets());
    act(() =>
      expect(result.current.rebuildSet(id, batteries(times('D', 4)))).toEqual(ok('updated'))
    );
    expectSound(4);
    expect(params()).toMatchObject({ width, depth });
  });

  it('moves an updated set off a pocket that stands too near', () => {
    const id = insert(batteries(times('AA', 1)));
    const [cell] = holes(params().cutouts);
    const near = circle('own', cell.x + 9, cell.y - 5, 10);
    useDesignerStore.getState().setParams({ cutouts: [...params().cutouts, near] });
    const { result } = renderHook(() => useToolSets());
    act(() => expect(result.current.rebuildSet(id, batteries(['AA']))).toEqual(ok('updated')));
    expectSound(2);
  });

  it('moves a wrench set that would grow up to a battery hole', () => {
    const wrenches = (sizes: string[]): ToolSetSpec => ({
      ...spec,
      family: 'combinationWrench',
      sizes,
    });
    const id = insert(wrenches(['8']));
    const pockets = () => params().cutouts.filter((c) => c.shape === 'path');
    const boxesOf = (list: Cutout[]) => cutBoxes(list, (c) => c.chamferWidth ?? 0);
    const alone = params().cutouts;
    const { result } = renderHook(() => useToolSets());
    act(() => expect(result.current.rebuildSet(id, wrenches(['8', '10']))).toEqual(ok('updated')));
    const grown = boxesOf(pockets());
    const right = Math.max(...grown.map((b) => b.maxX));
    const top = Math.max(...grown.map((b) => b.maxY));
    // A battery hole whose lead-in starts 0.5 mm from where the larger set ends.
    const cell: Cutout = {
      ...circle('cell', right + 0.5 + 0.8, top - 20, 14.5),
      chamferWidth: 0.6,
      toolSetPart: 'pocket:AA',
    };
    useDesignerStore.getState().setParams({ cutouts: [...alone, cell] });
    act(() => expect(result.current.rebuildSet(id, wrenches(['8', '10']))).toEqual(ok('updated')));
    const [hole] = boxesOf(params().cutouts.filter((c) => c.id === 'cell'));
    expect(pockets()).toHaveLength(2);
    for (const box of boxesOf(pockets())) {
      expect(boxesOverlap(box, hole, LEAST_WALL_MM - 1e-6)).toBe(false);
    }
  });

  it('loads as it was saved, with the number of each battery', () => {
    insert(batteries([...times('AAA', 7), ...times('AA', 5)]));
    const { cutouts, cutoutToolSets } = params();
    const loaded = migrateParams(JSON.parse(JSON.stringify(params())));
    expect(loaded.cutoutToolSets).toEqual(cutoutToolSets);
    expect(loaded.cutouts).toEqual(cutouts);
  });

  it('refuses a custom footprint that would leave a thin wall', () => {
    useDesignerStore.getState().setParams({
      width: 2,
      depth: 2,
      height: 6,
      cellMask: { cols: 2, rows: 2, cells: [1, 1, 1, 0] },
    });
    const { result } = renderHook(() => useToolSets());
    act(() => {
      result.current.insertSet(batteries(times('D', 4)));
    });
    expect(params().cutouts).toHaveLength(0);
  });
});
