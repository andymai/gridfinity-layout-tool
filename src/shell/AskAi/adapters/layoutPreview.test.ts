import { beforeEach, describe, expect, it } from 'vitest';
import type { PreparedCall } from '@/agent/client/session';
import { commandBus } from '@/core/cqrs';
import { createCqrsMutations } from '@/core/cqrs/integration/mutationsAdapter';
import { useHistoryStore } from '@/core/cqrs/undo/historyStore';
import { SHARED_PREVIEW_ID } from '@/core/constants';
import { useLayoutStore, useSharedPreviewStore } from '@/core/store';
import { binId, gridUnits, layoutId } from '@/core/types';
import type { Bin, Layout } from '@/core/types';
import { applyChange, prepareCalls } from '@/features/ask-ai/utils/browserCalls';
import { useProposedBins } from '@/features/grid-editor/store/proposedBins';
import type { ProposedBins } from '@/features/grid-editor';
import {
  createShapedTestLayout,
  createTestBin,
  createTestLayout,
  resetAllStores,
} from '@/test/testUtils';
import { endLayoutPreview, showLayoutPreview } from './layoutPreview';

const pliers = createTestBin({ id: binId('pliers'), label: 'Pliers' });
const glue = createTestBin({ id: binId('glue'), x: gridUnits(2), label: 'Glue' });

const open = (layout: Layout, id = 'desk'): void =>
  useLayoutStore.setState({ activeLayoutId: layoutId(id), layout });

const openPreview = (layout: Layout, source?: 'plan'): void => {
  useSharedPreviewStore
    .getState()
    .setSharedLayoutPreview(
      layout,
      layout.name,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      source
    );
  useLayoutStore.setState({ activeLayoutId: SHARED_PREVIEW_ID, layout });
};

const call = (ops: unknown[], layout = 'desk'): PreparedCall => ({
  id: 'toolu_layout',
  kind: 'change',
  title: 'Tidy up',
  preview: null,
  data: { input: { summary: 'Tidy up', ops }, layoutId: layout },
  unavailable: false,
});

const addM3 = {
  op: 'addBin',
  ref: 'm3',
  layer: { id: 'layer1' },
  x: 4,
  y: 1,
  width: 2,
  depth: 1,
  height: 3,
  label: 'M3',
};

const shown = (): ProposedBins | null => useProposedBins.getState().proposal;
interface Placed {
  readonly layerId: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly depth: number;
  readonly label: string;
}
const footprint = (bin: Placed): unknown[] => [
  bin.layerId,
  bin.x,
  bin.y,
  bin.width,
  bin.depth,
  bin.label,
];

beforeEach(() => {
  endLayoutPreview();
  resetAllStores();
  useHistoryStore.getState().clear();
  open(createTestLayout({ bins: [pliers, glue] }));
});

describe('the layout preview on the grid', () => {
  it('shows an added bin where it would land, in the colour of its category', () => {
    showLayoutPreview(call([addM3]));
    expect(shown()?.leaving).toEqual([]);
    expect(shown()?.bins).toHaveLength(1);
    expect(shown()?.bins[0]).toMatchObject({
      layerId: 'layer1',
      x: 4,
      y: 1,
      width: 2,
      depth: 1,
      label: 'M3',
      color: '#3b82f6',
    });
  });

  it('gives a bin of a new category the colour that the set gives it', () => {
    showLayoutPreview(
      call([
        { op: 'addCategory', ref: 'screws', name: 'Screws' },
        { ...addM3, category: { ref: 'screws' } },
      ])
    );
    const color = shown()?.bins[0]?.color;
    expect(color).toMatch(/^#[0-9a-f]{6}$/i);
    expect(color).not.toBe('#3b82f6');
  });

  it('shows a moved bin at its new place, and marks the place that it leaves', () => {
    showLayoutPreview(
      call([{ op: 'moveBin', bin: { id: 'pliers' }, layer: { id: 'layer1' }, x: 5, y: 3 }])
    );
    expect(shown()?.bins.map((bin) => [bin.id, bin.x, bin.y])).toEqual([['pliers', 5, 3]]);
    expect(shown()?.leaving).toEqual(['pliers']);
  });

  it('gives a moved shaped bin its shape and its half turn', () => {
    // A 2x2 L: its back-right 1x1 unit is empty.
    const cellMask = {
      cols: 4,
      rows: 4,
      cells: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 1, 1, 0, 0] as (0 | 1)[],
    };
    const shaped = createTestBin({
      id: binId('shaped'),
      label: 'L',
      width: gridUnits(2),
      depth: gridUnits(2),
      cellMask,
      halfTurned: true,
    });
    open(createTestLayout({ bins: [shaped] }));
    showLayoutPreview(
      call([{ op: 'moveBin', bin: { id: 'shaped' }, layer: { id: 'layer1' }, x: 3, y: 1 }])
    );
    expect(shown()?.bins[0]).toMatchObject({
      id: 'shaped',
      x: 3,
      y: 1,
      cellMask,
      halfTurned: true,
    });
  });

  it('marks a stashed bin and a deleted bin, with no ghost for either', () => {
    showLayoutPreview(
      call([
        { op: 'stashBin', bin: { id: 'pliers' } },
        { op: 'deleteBin', bin: { id: 'glue' } },
      ])
    );
    expect(shown()).toEqual({ bins: [], leaving: ['pliers', 'glue'] });
  });

  it('sends a new grid size with the bins that it stashes, and the ghosts in that grid', () => {
    showLayoutPreview(
      call([
        { op: 'setGridSize', width: 12, depth: 8 },
        { ...addM3, x: 10 },
      ])
    );
    expect(shown()?.grid).toEqual({ width: 12, depth: 8 });
    expect(shown()?.bins.map(footprint)).toEqual([['layer1', 10, 1, 2, 1, 'M3']]);

    showLayoutPreview(call([{ op: 'setGridSize', width: 2, depth: 8 }]));
    expect(shown()).toEqual({ grid: { width: 2, depth: 8 }, bins: [], leaving: ['glue'] });
  });

  it('shows no ghost for a grid shift, and marks the bins that it stashes', () => {
    const stays = createTestBin({ id: binId('stays'), x: gridUnits(1), label: 'Stays' });
    open(createShapedTestLayout({ bins: [stays] }));
    showLayoutPreview(call([{ op: 'setGridShift', x: 5 }]));
    expect(shown()).toBeNull();

    const edge = createTestBin({ id: binId('edge'), x: gridUnits(5), label: 'Edge' });
    open(createShapedTestLayout({ bins: [stays, edge] }));
    showLayoutPreview(call([{ op: 'setGridShift', x: 5 }]));
    expect(shown()).toEqual({ bins: [], leaving: ['edge'] });
  });

  it('shows a drawer shape on its grid, with the bins that it stashes', () => {
    const corner = createTestBin({ id: binId('corner'), x: gridUnits(4), y: gridUnits(2) });
    const layout = createTestLayout({ bins: [pliers, corner] });
    open({
      ...layout,
      drawer: { ...layout.drawer, width: gridUnits(6), depth: gridUnits(4) },
    });
    const points = [
      { x: 0, y: 0 },
      { x: 252, y: 0 },
      { x: 252, y: 84 },
      { x: 168, y: 84 },
      { x: 168, y: 168 },
      { x: 0, y: 168 },
    ];
    showLayoutPreview(call([{ op: 'setDrawerOutline', points }]));
    expect(shown()).toEqual({
      grid: { width: 6, depth: 4 },
      outline: points.map(({ x, y }) => ({ x: x / 42, y: y / 42 })),
      bins: [],
      leaving: ['corner'],
    });
  });

  it('says that a change takes the drawer shape off', () => {
    const layout = createTestLayout({ bins: [] });
    const vertices = [
      { x: 0, y: 0 },
      { x: 252, y: 0 },
      { x: 252, y: 84 },
      { x: 0, y: 168 },
    ];
    open({
      ...layout,
      drawer: {
        ...layout.drawer,
        width: gridUnits(6),
        depth: gridUnits(4),
        outline: { vertices },
      },
    });
    showLayoutPreview(call([{ op: 'setDrawerOutline', points: null }]));
    expect(shown()).toMatchObject({ grid: { width: 6, depth: 4 }, outline: null });
  });

  it('shows no ghost bins for a set that only sets Low-profile base', () => {
    showLayoutPreview(call([{ op: 'setLowProfileBase', enabled: true }]));
    expect(shown()).toBeNull();
  });

  it('shows no ghost bins for a set that only sets the print bed', () => {
    showLayoutPreview(call([{ op: 'setPrintBed', width: 180 }]));
    expect(shown()).toBeNull();
  });

  it('shows nothing for a set that changes no bin on the grid', () => {
    showLayoutPreview(call([{ op: 'addLayer', ref: 'top' }]));
    expect(shown()).toBeNull();
  });

  it('shows nothing for a malformed set, or a call with no data', () => {
    showLayoutPreview(call([{ op: 'addBin', layer: { id: 'layer1' }, x: -1 }]));
    expect(shown()).toBeNull();
    showLayoutPreview({ ...call([addM3]), data: null });
    expect(shown()).toBeNull();
  });

  it('follows the layout: a set that no longer fits shows nothing, and shows again when it fits', () => {
    showLayoutPreview(call([addM3]));
    const before = useLayoutStore.getState().layout;
    const blocker = createTestBin({ id: binId('blocker'), x: gridUnits(4), y: gridUnits(1) });
    open({ ...before, bins: [...before.bins, blocker] });
    expect(shown()).toBeNull();
    open(before);
    expect(shown()?.bins).toHaveLength(1);
  });

  it('shows only on the layout of its card', () => {
    showLayoutPreview(call([addM3]));
    const layout = useLayoutStore.getState().layout;
    open(layout, 'garage');
    expect(shown()).toBeNull();
    open(layout, 'desk');
    expect(shown()?.bins).toHaveLength(1);

    endLayoutPreview();
    showLayoutPreview(call([addM3], 'garage'));
    expect(shown()).toBeNull();
  });

  it('ends: the ghosts clear and no longer follow the layout', () => {
    showLayoutPreview(call([addM3]));
    endLayoutPreview();
    expect(shown()).toBeNull();
    const layout = useLayoutStore.getState().layout;
    open({ ...layout, bins: [pliers] });
    expect(shown()).toBeNull();
  });

  it('a newer preview takes the place of the one before', () => {
    showLayoutPreview(call([addM3]));
    showLayoutPreview(call([{ op: 'deleteBin', bin: { id: 'glue' } }]));
    expect(shown()).toEqual({ bins: [], leaving: ['glue'] });
    const layout = useLayoutStore.getState().layout;
    open({ ...layout, bins: [...layout.bins] });
    expect(shown()).toEqual({ bins: [], leaving: ['glue'] });
    endLayoutPreview();
    open({ ...layout, bins: [...layout.bins] });
    expect(shown()).toBeNull();
  });

  it('shows the bins that Apply writes', async () => {
    const card = call([
      { op: 'addCategory', ref: 'screws', name: 'Screws' },
      { ...addM3, category: { ref: 'screws' } },
      { op: 'moveBin', bin: { id: 'pliers' }, layer: { id: 'layer1' }, x: 5, y: 3 },
      { op: 'updateBin', bin: { id: 'glue' }, set: { label: 'Wood glue', width: 2 } },
    ]);
    showLayoutPreview(card);
    const ghosts = shown();
    endLayoutPreview();
    const live = useLayoutStore.getState().layout;

    const result = await applyChange(card, createCqrsMutations(commandBus));
    expect(result).toMatchObject({ outcome: 'applied' });
    const applied = useLayoutStore.getState().layout;
    const writes = applied.bins.filter((bin) => {
      const was = live.bins.find((old) => old.id === bin.id);
      return was === undefined || JSON.stringify(was) !== JSON.stringify(bin);
    });
    expect(ghosts?.bins.map(footprint).sort()).toEqual(writes.map(footprint).sort());
    const colorOf = (bin: Bin): string | undefined =>
      applied.categories.find((category) => category.id === bin.category)?.color;
    expect(ghosts?.bins.map((bin) => bin.color).sort()).toEqual(writes.map(colorOf).sort());
    expect(ghosts?.leaving).toEqual(['pliers', 'glue']);
    for (const id of ghosts?.leaving ?? []) {
      const was = live.bins.find((bin) => bin.id === id);
      const now = applied.bins.find((bin) => bin.id === id);
      expect(was && now && footprint(was)).not.toEqual(now && footprint(now));
    }
  });

  it('shows ghost bins on an unsaved plan, and none once a shared layout replaces it', async () => {
    const plan = createTestLayout({ name: 'Cutlery plan', bins: [pliers, glue] });
    openPreview(plan, 'plan');
    const [card] = await prepareCalls(
      [{ id: 'c', name: 'propose_changes', input: { summary: 'Tidy up', ops: [addM3] } }],
      (key: string) => key
    );
    if (!card) throw new Error('no card');
    showLayoutPreview(card);
    expect(shown()?.bins.map((bin) => bin.label)).toEqual(['M3']);

    openPreview({ ...plan, name: 'Shared drawer' });
    expect(shown()).toBeNull();
  });

  it('clears the ghosts when a shared layout opens with the layout written before the preview', async () => {
    const plan = createTestLayout({ name: 'Cutlery plan', bins: [pliers, glue] });
    openPreview(plan, 'plan');
    const [card] = await prepareCalls(
      [{ id: 'c', name: 'propose_changes', input: { summary: 'Tidy up', ops: [addM3] } }],
      (key: string) => key
    );
    if (!card) throw new Error('no card');
    showLayoutPreview(card);
    expect(shown()?.bins.map((bin) => bin.label)).toEqual(['M3']);

    const shared = { ...plan, name: 'Shared drawer' };
    useLayoutStore.setState({ activeLayoutId: SHARED_PREVIEW_ID, layout: shared });
    useSharedPreviewStore.getState().setSharedLayoutPreview(shared, shared.name);
    expect(shown()).toBeNull();
  });

  it('applies a set to an unsaved plan in place, as one undo step', async () => {
    const plan = createTestLayout({ name: 'Cutlery plan', bins: [pliers, glue] });
    openPreview(plan, 'plan');
    const [card] = await prepareCalls(
      [{ id: 'c', name: 'propose_changes', input: { summary: 'Tidy up', ops: [addM3] } }],
      (key: string) => key
    );
    if (!card) throw new Error('no card');
    const result = await applyChange(card, createCqrsMutations(commandBus));
    expect(result).toMatchObject({ outcome: 'applied' });
    expect(useLayoutStore.getState().activeLayoutId).toBe(SHARED_PREVIEW_ID);
    expect(useLayoutStore.getState().layout.bins.map((bin) => bin.label)).toContain('M3');
    expect(useHistoryStore.getState().past).toHaveLength(1);
    useHistoryStore.getState().undo();
    expect(useLayoutStore.getState().layout.bins).toHaveLength(2);
  });

  it('holds a throw of the run, so the edit that changed the layout goes through', () => {
    showLayoutPreview(call([addM3]));
    const layout = useLayoutStore.getState().layout;
    const broken = { ...layout, categories: null } as unknown as Layout;
    expect(() => open(broken)).not.toThrow();
    expect(shown()).toBeNull();
  });
});
