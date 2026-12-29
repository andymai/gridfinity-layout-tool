import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { manageItemData } from '@/agent/contract';
import { createDefaultLayout } from '@/core/constants';
import { err, isOk, ok, storageUnavailable } from '@/core/result';
import type { Result } from '@/core/result';
import {
  createLayoutEntry,
  loadLayoutAsync,
  loadLibraryAsync,
  saveLayoutWithMetadata,
} from '@/core/storage';
import { clearAllData } from '@/core/storage/backends/indexedDB';
import * as storage from '@/core/storage';
import { useLayoutStore, useLibraryStore } from '@/core/store';
import { layoutAdapter } from '@/core/sync/adapters/layoutAdapter';
import type { AdapterChange } from '@/core/sync/adapters/types';
import { designId, layoutId } from '@/core/types';
import type { Layout } from '@/core/types';
import { changeOwnerOf, registerItemManager } from '@/features/ask-ai/adapter';
import { useAskAiDecisions } from '@/features/ask-ai/store/askAiDecisions';
import {
  applyDeleteCall,
  deleteData,
  prepareDeleteCall,
} from '@/features/ask-ai/utils/deleteCalls';
import { saveDesign, useDesignerStore } from '@/features/bin-designer';
import {
  createVariant,
  deleteDesign,
  loadDesign,
  updateDesignParams,
} from '@/features/bin-designer/storage/DesignerStorage';
import * as designerStorage from '@/features/bin-designer/storage/DesignerStorage';
import { loadRegistry, registerDesign } from '@/features/bin-designer/store/customBinRegistry';
import { designAdapter } from '@/features/bin-designer/sync/designAdapter';
import { createTestBin, resetAllStores } from '@/test/testUtils';
import { itemManager } from './itemManager';

const t = (key: string, vars?: Readonly<Record<string, string | number>>): string =>
  vars === undefined ? key : `${key} ${JSON.stringify(vars)}`;

function valueOf<T>(result: Result<T, unknown>): T {
  if (!isOk(result)) throw new Error('failed');
  return result.value;
}

async function layout(name: string, changes: Partial<Layout> = {}): Promise<string> {
  const { library } = useLibraryStore.getState();
  const saved = { ...createDefaultLayout(), ...changes, name };
  const activate = library.entries.length === 0;
  const made = valueOf(await createLayoutEntry(saved, library, { activate }));
  useLibraryStore.setState({ library: made.library });
  if (activate) {
    useLayoutStore.setState({ activeLayoutId: layoutId(made.layoutId), layout: saved });
  }
  return made.layoutId;
}

async function design(name: string): Promise<string> {
  const { params } = useDesignerStore.getState();
  const saved = valueOf(
    await saveDesign({ name, params, thumbnail: null, exportFileNameConfig: null })
  );
  registerDesign(saved);
  return saved.id;
}

const card = (input: object, id = 'toolu_d') =>
  prepareDeleteCall({ id, name: 'manage_item', input: { action: 'delete', ...input } }, t);

const reasonOf = async (input: object): Promise<unknown> => (await card(input)).settled;

async function applied(call: Awaited<ReturnType<typeof card>>, signal?: AbortSignal) {
  expect(call.settled).toBeUndefined();
  const data = await applyDeleteCall(call, signal);
  expect(manageItemData.safeParse(data).success).toBe(true);
  return data;
}

const undo = (id = 'toolu_d') => Promise.resolve(changeOwnerOf('delete')?.undo(id));
const canUndo = (id = 'toolu_d') => changeOwnerOf('delete')?.canUndo(id);
const names = () => useLibraryStore.getState().library.entries.map(({ name }) => name);

describe('delete from an Ask AI card', () => {
  beforeEach(async () => {
    resetAllStores();
    localStorage.clear();
    await clearAllData();
    useDesignerStore.setState({ currentDesignId: null });
    const { library } = useLibraryStore.getState();
    useLibraryStore.setState({ library: { ...library, entries: [] } });
    registerItemManager(() => Promise.resolve(itemManager));
    await layout('Desk');
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    registerItemManager(null);
  });

  it('deletes a layout and a design from one card, and one Undo puts both back', async () => {
    const garage = await layout('Garage');
    const vice = await design('Vice');
    const call = await card({ kind: 'layout', id: garage, more: [{ kind: 'design', id: vice }] });
    expect(deleteData(call)?.deletes?.map(({ name }) => name)).toEqual(['Garage', 'Vice']);
    expect(await applied(call)).toMatchObject({
      outcome: 'applied',
      name: 'Garage',
      more: [{ kind: 'design', name: 'Vice' }],
    });
    expect(names()).toEqual(['Desk']);
    expect(await loadLayoutAsync(garage)).toBeNull();
    expect(isOk(await loadDesign(designId(vice)))).toBe(false);
    expect(loadRegistry().some(({ id }) => id === vice)).toBe(false);
    expect(canUndo()).toBe(true);
    expect(await undo()).toBe(true);
    expect(canUndo()).toBe(false);
    expect(names()).toEqual(['Desk', 'Garage']);
    expect((await loadLayoutAsync(garage))?.name).toBe('Garage');
    expect((await loadLibraryAsync())?.entries).toHaveLength(2);
    expect(valueOf(await loadDesign(designId(vice))).name).toBe('Vice');
    expect(loadRegistry().some(({ id }) => id === vice)).toBe(true);
  });

  it('gives the size of a bin from its params, and of an imported item from its stored facts', async () => {
    const vice = await design('Vice');
    const { width, depth, height } = useDesignerStore.getState().params;
    const [bin] = deleteData(await card({ kind: 'design', id: vice }))?.deletes ?? [];
    expect(bin.size).toBe(`${width}×${depth}×${height}`);
    vi.spyOn(itemManager, 'deletableDesigns').mockResolvedValue(
      ok([
        {
          id: vice,
          name: 'Tray',
          modified: 1,
          variantOf: null,
          kind: 'importedMesh',
          envelope: { width: 2, depth: 3, gridUnitMm: 42, heightUnitMm: 7 },
          structure: { kind: 'importedMesh', heightUnits: 6, sourceFileName: 'tray.stl' },
        },
      ])
    );
    const [tray] = deleteData(await card({ kind: 'design', id: vice }))?.deletes ?? [];
    expect(tray.size).toBe('2×3×6');
  });

  it('gives sync a restore that is 1 ms later than its delete, when both happen in the same ms', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() });
    const garage = await layout('Garage');
    const vice = await design('Vice');
    const seen: AdapterChange[] = [];
    const stops = [layoutAdapter, designAdapter].map((adapter) =>
      adapter.subscribe((change) => seen.push(change))
    );
    await applied(await card({ kind: 'layout', id: garage, more: [{ kind: 'design', id: vice }] }));
    await undo();
    for (const stop of stops) stop();
    const listed = [...(await layoutAdapter.list()), ...(await designAdapter.list())];
    for (const id of [garage, vice]) {
      const changes = seen.filter((change) => change.id === id);
      expect(changes.map(({ kind }) => kind)).toEqual(['delete', 'put']);
      const restoredAt = changes[0].modifiedAt + 1;
      expect(changes[1].modifiedAt).toBe(restoredAt);
      expect(listed.find((one) => one.id === id)?.modifiedAt).toBe(restoredAt);
    }
  });

  it('gives sync a restore that is later than its delete, when the clock goes back before the Undo', async () => {
    const start = Date.now();
    vi.useFakeTimers({ toFake: ['Date'], now: start });
    const garage = await layout('Garage');
    const vice = await design('Vice');
    const seen: AdapterChange[] = [];
    const stops = [layoutAdapter, designAdapter].map((adapter) =>
      adapter.subscribe((change) => seen.push(change))
    );
    vi.setSystemTime(start + 10_000);
    await applied(await card({ kind: 'layout', id: garage, more: [{ kind: 'design', id: vice }] }));
    vi.setSystemTime(start + 9_900);
    await undo();
    for (const stop of stops) stop();
    for (const id of [garage, vice]) {
      expect(seen.filter((change) => change.id === id)).toMatchObject([
        { kind: 'delete', modifiedAt: start + 10_000 },
        { kind: 'put', modifiedAt: start + 10_001 },
      ]);
    }
  });

  it('keeps the open layout, the open design and a design on a bin of any saved layout', async () => {
    const { activeLayoutId } = useLayoutStore.getState();
    const vice = await design('Vice');
    const open = { reason: expect.stringContaining('is open') };
    expect(await reasonOf({ kind: 'layout', id: activeLayoutId })).toMatchObject(open);
    useDesignerStore.setState({ currentDesignId: vice });
    expect(await reasonOf({ kind: 'design', id: vice })).toMatchObject(open);
    useDesignerStore.setState({ currentDesignId: null });
    await layout('Garage', { bins: [createTestBin({ linkedDesignId: designId(vice) })] });
    expect(await reasonOf({ kind: 'design', id: vice })).toMatchObject({
      reason: expect.stringContaining('on bins in "Garage"'),
    });
  });

  it('refuses at Apply when the item changed, opened or got a bin after the card', async () => {
    const garage = await layout('Garage');
    const vice = await design('Vice');
    const layoutCard = await card({ kind: 'layout', id: garage });
    const designCard = await card({ kind: 'design', id: vice });
    useLayoutStore.setState({
      layout: {
        ...createDefaultLayout(),
        bins: [createTestBin({ linkedDesignId: designId(vice) })],
      },
    });
    expect(await applied(designCard)).toMatchObject({ outcome: 'refused' });
    const { library } = useLibraryStore.getState();
    useLibraryStore.setState({
      library: {
        ...library,
        entries: library.entries.map((one) => ({ ...one, modifiedAt: one.modifiedAt + 9 })),
      },
    });
    expect(await applied(layoutCard)).toMatchObject({
      outcome: 'refused',
      reason: expect.stringContaining('changed since'),
    });
    expect(names()).toEqual(['Desk', 'Garage']);
    expect(isOk(await loadDesign(designId(vice)))).toBe(true);
    expect(canUndo()).toBe(false);
  });

  it('stops at an item that does not delete, names it, and Undo restores the rest', async () => {
    const garage = await layout('Garage');
    const [vice, clamp] = [await design('Vice'), await design('Clamp')];
    const more = [
      { kind: 'design', id: vice },
      { kind: 'design', id: clamp },
    ];
    const call = await card({ kind: 'layout', id: garage, more });
    vi.spyOn(itemManager, 'deleteDesign').mockResolvedValue(ok(null));
    expect(await applied(call)).toMatchObject({
      outcome: 'applied',
      name: 'Garage',
      kept: [
        { kind: 'design', name: 'Vice' },
        { kind: 'design', name: 'Clamp' },
      ],
    });
    await undo();
    expect(names()).toEqual(['Desk', 'Garage']);
  });

  it('keeps Undo for the items that did not come back', async () => {
    const garage = await layout('Garage');
    const vice = await design('Vice');
    await applied(await card({ kind: 'layout', id: garage, more: [{ kind: 'design', id: vice }] }));
    const restore = vi.spyOn(storage, 'restoreLayout').mockRejectedValueOnce(new Error('full'));
    expect(await undo()).toBe(false);
    expect(restore).toHaveBeenCalledOnce();
    expect(isOk(await loadDesign(designId(vice)))).toBe(true);
    expect(names()).toEqual(['Desk']);
    expect(canUndo()).toBe(true);
    await deleteDesign(designId(vice));
    expect(await undo()).toBe(true);
    expect(names()).toEqual(['Desk', 'Garage']);
    expect(isOk(await loadDesign(designId(vice)))).toBe(false);
  });

  it('keeps a layout that another tab saved after the card', async () => {
    const garage = await layout('Garage');
    const call = await card({ kind: 'layout', id: garage });
    const saved = await loadLayoutAsync(garage);
    const { library } = useLibraryStore.getState();
    if (saved === null) throw new Error('no layout');
    valueOf(await saveLayoutWithMetadata(garage, { ...saved, name: 'Theirs' }, library));
    expect(await applied(call)).toMatchObject({ outcome: 'refused' });
    expect((await loadLayoutAsync(garage))?.name).toBe('Theirs');
  });

  it('stops an Apply that already waits for the delete', async () => {
    const garage = await layout('Garage');
    const vice = await design('Vice');
    for (const input of [
      { kind: 'layout', id: garage },
      { kind: 'design', id: vice },
    ]) {
      const call = await card(input);
      const stop = new AbortController();
      const manager = vi.spyOn(itemManager, 'deletableDesigns');
      const pending = applied(call, stop.signal);
      await Promise.resolve();
      stop.abort();
      expect(await pending).toMatchObject({ reason: expect.stringContaining('stopped') });
      manager.mockRestore();
    }
    expect(names()).toEqual(['Desk', 'Garage']);
    expect(isOk(await loadDesign(designId(vice)))).toBe(true);
  });

  it('keeps a design that a layout from another tab uses, which this tab does not list', async () => {
    const vice = await design('Vice');
    const { library } = useLibraryStore.getState();
    await layout('Theirs', { bins: [createTestBin({ linkedDesignId: designId(vice) })] });
    useLibraryStore.setState({ library });
    expect(await reasonOf({ kind: 'design', id: vice })).toMatchObject({
      reason: expect.stringContaining('on bins in "Theirs"'),
    });
  });

  it('keeps a design that got a variant while the item before it was deleted', async () => {
    const [vice, clamp] = [await design('Vice'), await design('Clamp')];
    const call = await card({ kind: 'design', id: vice, more: [{ kind: 'design', id: clamp }] });
    const { deleteDesign: remove } = itemManager;
    vi.spyOn(itemManager, 'deleteDesign').mockImplementationOnce(async (...args) => {
      valueOf(await createVariant(designId(clamp), 'Small clamp', {}));
      return remove(...args);
    });
    expect(await applied(call)).toMatchObject({
      outcome: 'applied',
      name: 'Vice',
      kept: [{ kind: 'design', name: 'Clamp' }],
    });
    expect(await reasonOf({ kind: 'design', id: clamp })).toMatchObject({
      reason: expect.stringContaining('"Small clamp"'),
    });
  });

  it('brings a variant back in step with its parent', async () => {
    const vice = await design('Vice');
    const small = valueOf(await createVariant(designId(vice), 'Small', {}));
    await applied(await card({ kind: 'design', id: small.id }));
    const { params } = valueOf(await loadDesign(designId(vice)));
    if (params === undefined) throw new Error('no params');
    const wider = { ...params, width: params.width + 1 };
    valueOf(await updateDesignParams(designId(vice), wider));
    expect(await undo()).toBe(true);
    expect(valueOf(await loadDesign(small.id)).params?.width).toBe(wider.width);
  });

  it('keeps Undo until a variant is in step with its parent, and needs no parent', async () => {
    const vice = await design('Vice');
    const small = valueOf(await createVariant(designId(vice), 'Small', {}));
    await applied(await card({ kind: 'design', id: small.id }));
    const { params } = valueOf(await loadDesign(designId(vice)));
    if (params === undefined) throw new Error('no params');
    const wider = { ...params, width: params.width + 1 };
    valueOf(await updateDesignParams(designId(vice), wider));
    vi.spyOn(designerStorage, 'updateVariantOverrides').mockResolvedValueOnce(
      err(storageUnavailable('indexedDB'))
    );
    expect(await undo()).toBe(false);
    expect(canUndo()).toBe(true);
    expect(await undo()).toBe(true);
    expect(valueOf(await loadDesign(small.id)).params?.width).toBe(wider.width);

    await applied(await card({ kind: 'design', id: small.id }));
    await deleteDesign(designId(vice));
    expect(await undo()).toBe(true);
    expect(valueOf(await loadDesign(small.id)).params?.width).toBe(wider.width);
  });

  it('deletes no design that the designer holds, or that has another time', async () => {
    const vice = await design('Vice');
    const modified = Date.parse(valueOf(await loadDesign(designId(vice))).updatedAt);
    const stays = (): boolean => true;
    expect(valueOf(await itemManager.deleteDesign(vice, modified - 1, stays))).toBeNull();
    useDesignerStore.setState({ currentDesignId: vice });
    expect(valueOf(await itemManager.deleteDesign(vice, modified, stays))).toBeNull();
    useDesignerStore.setState({ currentDesignId: null });
    expect(valueOf(await itemManager.deleteDesign(vice, modified, () => false))).toBeNull();
    expect(isOk(await loadDesign(designId(vice)))).toBe(true);
  });

  it('lets the deleted copies go with the row that has their Undo', async () => {
    const garage = await layout('Garage');
    await applied(await card({ kind: 'layout', id: garage }));
    const { record } = useAskAiDecisions.getState();
    record('toolu_d', { outcome: 'applied', summary: 'Garage', tool: 'delete' });
    expect(canUndo()).toBe(true);
    for (let row = 0; row < 40; row++) record(`later_${row}`, { outcome: 'declined', summary: '' });
    expect(useAskAiDecisions.getState().decisions).not.toHaveProperty('toolu_d');
    expect(canUndo()).toBe(false);
  });

  it('deletes nothing after Stop', async () => {
    const garage = await layout('Garage');
    const call = await card({ kind: 'layout', id: garage });
    expect(await applied(call, AbortSignal.abort())).toMatchObject({ outcome: 'refused' });
    expect(names()).toEqual(['Desk', 'Garage']);
  });
});
