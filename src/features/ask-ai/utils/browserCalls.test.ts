import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SHARED_PREVIEW_ID } from '@/core/constants';
import { err, ok } from '@/core/result';
import { useLayoutStore, useLibraryStore } from '@/core/store';
import { binId, gridUnits, heightUnits, layerId, layoutId } from '@/core/types';
import type { Bin } from '@/core/types';
import type { Mutations } from '@/shared/contexts';
import { createTestLayout, resetAllStores } from '@/test/testUtils';
import { applyChange, prepareCalls } from './browserCalls';

const t = (key: string, vars?: Record<string, unknown>): string =>
  vars ? `${key} ${JSON.stringify(vars)}` : key;
const base = createTestLayout();
const pliers: Bin = {
  id: binId('a'),
  layerId: layerId('layer1'),
  x: gridUnits(0),
  y: gridUnits(0),
  width: gridUnits(2),
  depth: gridUnits(2),
  height: heightUnits(3),
  category: base.categories[0].id,
  label: 'Pliers',
  notes: '',
};
const addAt = (x: number) => ({
  summary: 'Add M3',
  ops: [
    { op: 'addBin', ref: 'm3', layer: { id: 'layer1' }, x, y: 0, width: 1, depth: 1, height: 3 },
  ],
});

beforeEach(() => {
  resetAllStores();
  const layout = createTestLayout({ name: 'Desk', bins: [pliers] });
  useLayoutStore.setState({ layout, activeLayoutId: layoutId('desk') });
  useLibraryStore.setState({
    library: {
      ...useLibraryStore.getState().library,
      activeLayoutId: layoutId('desk'),
      entries: [
        {
          id: layoutId('desk'),
          name: 'Desk',
          createdAt: 1,
          modifiedAt: 2,
          preview: {
            drawerWidth: layout.drawer.width,
            drawerDepth: layout.drawer.depth,
            drawerHeight: layout.drawer.height,
            binCount: 1,
            layerCount: 1,
            binMap: [],
          },
        },
      ],
    },
  });
});

describe('prepareCalls', () => {
  it('reads the open layout from the editor, with the text that the model reads', async () => {
    const [read] = await prepareCalls([{ id: 'r', name: 'read_my_layout', input: {} }], t);
    expect(read).toMatchObject({
      id: 'r',
      unavailable: false,
      title: 'askAi.read.layout {"name":"Desk"}',
    });
    expect(read?.preview).toContain('"Pliers" (id "a")');
  });

  it('marks a change for the reader to decide, and sends one that the app refused at once', async () => {
    const [ready, unknown] = await prepareCalls(
      [
        { id: 'c1', name: 'propose_changes', input: addAt(3) },
        { id: 'x', name: 'delete_everything', input: {} },
      ],
      t
    );
    expect(ready).toMatchObject({ kind: 'change', title: 'Add M3', unavailable: false });
    expect(ready?.settled).toBeUndefined();
    expect(unknown).toMatchObject({ unavailable: true });
    const [refused] = await prepareCalls(
      [{ id: 'c2', name: 'propose_changes', input: addAt(0) }],
      t
    );
    expect(refused?.settled).toMatchObject({ outcome: 'refused', change: 1 });
  });

  it('sends back every set of a request with more than one, as one Apply must be one Undo', async () => {
    const calls = await prepareCalls(
      [
        { id: 'c1', name: 'propose_changes', input: addAt(3) },
        { id: 'r', name: 'read_my_layout', input: {} },
        { id: 'c2', name: 'propose_changes', input: addAt(4) },
      ],
      t
    );
    const refused = {
      outcome: 'refused',
      change: null,
      reason: expect.stringContaining('one propose_changes call'),
    };
    expect(calls).toMatchObject([
      { id: 'c1', kind: 'change', settled: refused },
      { id: 'r', unavailable: false },
      { id: 'c2', kind: 'change', settled: refused },
    ]);
    expect(calls[1]?.settled).toBeUndefined();
  });

  it('reads no layout of the reader while the editor shows a preview', async () => {
    useLayoutStore.setState({ activeLayoutId: SHARED_PREVIEW_ID });
    const [read, list] = await prepareCalls(
      [
        { id: 'r', name: 'read_my_layout', input: {} },
        { id: 'l', name: 'list_my_layouts', input: {} },
      ],
      t
    );
    expect(read).toMatchObject({ data: { layout: null }, title: 'askAi.read.noLayout' });
    expect(list?.data).toMatchObject({ layouts: [{ id: 'desk', active: false }] });
  });
});

describe('applyChange', () => {
  it('runs the set again on the layout as it is now, then applies it as one command', async () => {
    const [call] = await prepareCalls([{ id: 'c', name: 'propose_changes', input: addAt(3) }], t);
    if (!call) throw new Error('no call');
    const applyChangeSet = vi.fn(() => ok({ refs: { m3: 'bin-9' } }));
    const mutations = { applyChangeSet } as unknown as Mutations;
    expect(await applyChange(call, mutations)).toEqual({
      outcome: 'applied',
      added: { m3: 'bin-9' },
    });
    expect(applyChangeSet).toHaveBeenCalledWith(
      expect.objectContaining({ layoutId: 'desk', summary: 'Add M3' })
    );

    // A bin drawn on that spot after the preview: the set no longer fits.
    useLayoutStore.setState({
      layout: {
        ...useLayoutStore.getState().layout,
        bins: [
          pliers,
          { ...pliers, id: binId('b'), x: gridUnits(3), width: gridUnits(1), depth: gridUnits(1) },
        ],
      },
    });
    applyChangeSet.mockClear();
    expect(await applyChange(call, mutations)).toMatchObject({ outcome: 'refused', change: 1 });
    expect(applyChangeSet).not.toHaveBeenCalled();
  });

  it('applies a set only to the layout that it was made for', async () => {
    const [call] = await prepareCalls([{ id: 'c', name: 'propose_changes', input: addAt(3) }], t);
    if (!call) throw new Error('no call');
    const applyChangeSet = vi.fn(() => ok({ refs: { m3: 'bin-9' } }));
    const mutations = { applyChangeSet } as unknown as Mutations;
    useLayoutStore.setState({ activeLayoutId: layoutId('shop') });
    expect(await applyChange(call, mutations)).toMatchObject({
      outcome: 'refused',
      change: null,
      reason: expect.stringContaining('another layout'),
    });
    expect(applyChangeSet).not.toHaveBeenCalled();
    useLayoutStore.setState({ activeLayoutId: layoutId('desk') });
    expect(await applyChange(call, mutations)).toMatchObject({ outcome: 'applied' });
  });

  it('reports what the command refused', async () => {
    const [call] = await prepareCalls([{ id: 'c', name: 'propose_changes', input: addAt(3) }], t);
    if (!call) throw new Error('no call');
    const mutations = {
      applyChangeSet: () =>
        err({
          type: 'LayoutError',
          code: 'LAYOUT_INVALID_OPERATION',
          operation: 'x',
          reason: 'No.',
        }),
    } as unknown as Mutations;
    expect(await applyChange(call, mutations)).toMatchObject({ outcome: 'refused', change: null });
  });
});
