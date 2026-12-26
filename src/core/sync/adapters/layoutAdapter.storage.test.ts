// Real storage: IndexedDB (fake-indexeddb), with no mock between the sync
// adapter and it. The other tab is a writer that holds its own library.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createDefaultLayout } from '@/core/constants';
import { isOk } from '@/core/result';
import {
  createLayoutEntry,
  getLayoutStorageKey,
  loadLayoutAsync,
  loadLibraryAsync,
  saveLayoutWithMetadata,
} from '@/core/storage';
import { clearAllData, deleteLayout } from '@/core/storage/backends/indexedDB';
import { useLibraryStore } from '@/core/store';
import type { Layout, LayoutEntry, LayoutId, LayoutLibrary } from '@/core/types';
import { expectOk, resetAllStores } from '@/test/testUtils';
import { FOLDER_SCHEMA_VERSION, LAYOUT_SCHEMA_VERSION } from '../payloadKey';
import { folderAdapter } from './folderAdapter';
import { layoutAdapter } from './layoutAdapter';

const EMPTY: LayoutLibrary = {
  version: '1.0',
  activeLayoutId: '' as LayoutId,
  settings: {},
  entries: [],
};

const named = (name: string): Layout => ({ ...createDefaultLayout(), name });

const step = (): Promise<void> => new Promise((done) => setImmediate(done));

const entryIn = (library: LayoutLibrary | null, id: string): LayoutEntry | undefined =>
  library?.entries.find((entry) => entry.id === id);

describe('layoutAdapter beside a save in another tab', () => {
  let library: LayoutLibrary;
  let id: string;
  let other: string;

  beforeEach(async () => {
    resetAllStores();
    await clearAllData();
    const first = expectOk(await createLayoutEntry(named('Drawer'), EMPTY, { activate: true }));
    const second = expectOk(await createLayoutEntry(named('Shelf'), first.library));
    ({ library } = second);
    id = first.layoutId;
    other = second.layoutId;
    useLibraryStore.getState().setLibrary(library);
  });

  const createdAt = (): number => entryIn(library, id)?.modifiedAt ?? 0;

  const pull = (modifiedAt: number, onKeptLocal?: () => void): Promise<void> =>
    layoutAdapter.applyRemote(
      { id, payload: named('Remote'), modifiedAt, schemaVersion: LAYOUT_SCHEMA_VERSION },
      onKeptLocal
    );

  const saveElsewhere = (
    layoutId: string,
    name: string
  ): ReturnType<typeof saveLayoutWithMetadata> =>
    saveLayoutWithMetadata(layoutId, named(name), library);

  // A step is one turn of the event loop, so the save meets the pull at each
  // stage of its read and its write. Late in the pull, storage refuses the save.
  it.each([0, 1, 2, 3, 4])('keeps a later save that lands %i steps into a pull', async (steps) => {
    const onKeptLocal = vi.fn();
    const pulling = pull(createdAt() + 1, onKeptLocal);
    for (let taken = 0; taken < steps; taken++) await step();
    vi.spyOn(Date, 'now').mockReturnValue(createdAt() + 5000);
    const saved = await saveElsewhere(id, 'Saved in the other tab');
    vi.restoreAllMocks();
    await pulling;

    const kept = isOk(saved);
    expect((await loadLayoutAsync(id))?.name).toBe(kept ? 'Saved in the other tab' : 'Remote');
    expect(entryIn(await loadLibraryAsync(), id)?.modifiedAt).toBe(createdAt() + (kept ? 5000 : 1));
    expect(onKeptLocal).toHaveBeenCalledTimes(kept ? 1 : 0);
    if (kept) expect(useLibraryStore.getState().library).toEqual(library);
  });

  it('keeps the later save of another layout', async () => {
    const { entry: later } = expectOk(await saveElsewhere(other, 'Shelf, edited'));

    await pull(createdAt() + 1);

    const stored = await loadLibraryAsync();
    expect(entryIn(stored, id)?.name).toBe('Remote');
    expect(entryIn(stored, other)).toEqual(later);
  });

  it('restores a layout whose document is gone, whatever its time', async () => {
    await deleteLayout(getLayoutStorageKey(id));

    await pull(createdAt() - 1);

    expect((await loadLayoutAsync(id))?.name).toBe('Remote');
    expect(entryIn(await loadLibraryAsync(), id)?.modifiedAt).toBe(createdAt() - 1);
  });

  it('removes a layout deleted elsewhere, and keeps the later save of another layout', async () => {
    const { entry: later } = expectOk(await saveElsewhere(other, 'Shelf, edited'));

    await layoutAdapter.applyRemoteDelete(id);

    expect((await loadLibraryAsync())?.entries).toEqual([later]);
  });

  it('keeps the entry of a layout that the other tab saved after the delete was read', async () => {
    const { entry: later } = expectOk(await saveElsewhere(id, 'Drawer, edited'));

    await layoutAdapter.applyRemoteDelete(id);

    expect(entryIn(await loadLibraryAsync(), id)).toEqual(later);
  });

  it('keeps the later save of a layout when a folder is pulled', async () => {
    const { entry: later } = expectOk(await saveElsewhere(other, 'Shelf, edited'));

    await folderAdapter.applyRemote({
      id: 'folder_1_a',
      payload: { name: 'Study', parentId: null, createdAt: 1 },
      modifiedAt: 1000,
      schemaVersion: FOLDER_SCHEMA_VERSION,
    });

    const stored = await loadLibraryAsync();
    expect(stored?.folders?.map((folder) => folder.name)).toEqual(['Study']);
    expect(entryIn(stored, other)).toEqual(later);
  });
});
