// Real storage: IndexedDB (fake-indexeddb), with no mock between the sync
// adapter and it. The other tab is a writer that holds its own library.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createDefaultLayout } from '@/core/constants';
import { isOk } from '@/core/result';
import {
  createLayoutEntry,
  getLayoutStorageKey,
  liftContents,
  loadLayoutAsync,
  loadLibraryAsync,
  saveLayoutWithMetadata,
  saveLibrary,
} from '@/core/storage';
import { clearAllData, deleteLayout } from '@/core/storage/backends/indexedDB';
import { noteReloadedCopy, useLayoutStore, useLibraryStore } from '@/core/store';
import type { Layout, LayoutEntry, LayoutFolder, LayoutId, LayoutLibrary } from '@/core/types';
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

  it('keeps an unsaved edit of a found layout when its own upload comes back', async () => {
    const entries = library.entries.map((entry) => ({ ...entry, modifiedAt: 1 }));
    expectOk(await saveLibrary({ ...library, entries }));
    useLibraryStore.getState().setLibrary({ ...library, entries });
    useLayoutStore.getState().importLayout(named('Drawer'), id as LayoutId, 'init');
    const sent = await layoutAdapter.get(id);
    if (!sent) throw new Error('The found layout is not here');
    const edited = { ...sent.payload, name: 'Edited' };
    useLayoutStore.getState().importLayout(edited, id as LayoutId, 'init');

    await layoutAdapter.applyRemote({ ...sent, schemaVersion: LAYOUT_SCHEMA_VERSION });

    expect(useLayoutStore.getState().layout.name).toBe('Edited');
    expect(sent.modifiedAt).toBeGreaterThan(1);
  });

  it('removes a layout deleted elsewhere, and keeps the later save of another layout', async () => {
    const { entry: later } = expectOk(await saveElsewhere(other, 'Shelf, edited'));

    await layoutAdapter.applyRemoteDelete(id);

    expect((await loadLibraryAsync())?.entries).toEqual([later]);
  });

  it('keeps the entry of a layout that the other tab saved after the delete was read', async () => {
    const { entry: later } = expectOk(await saveElsewhere(id, 'Drawer, edited'));

    await layoutAdapter.applyRemoteDelete(id, later.modifiedAt - 1);

    expect(entryIn(await loadLibraryAsync(), id)).toEqual(later);
  });

  it('removes a layout that was deleted after the save in the other tab', async () => {
    const { entry: later } = expectOk(await saveElsewhere(id, 'Drawer, edited'));

    await layoutAdapter.applyRemoteDelete(id, later.modifiedAt + 1);

    expect(entryIn(await loadLibraryAsync(), id)).toBeUndefined();
    expect(entryIn(useLibraryStore.getState().library, id)).toBeUndefined();
  });

  it('leaves the open layout alone when the other tab saved it after the delete', async () => {
    useLayoutStore.getState().importLayout(named('Drawer'), id as LayoutId, 'remote');
    noteReloadedCopy(id, useLayoutStore.getState().layout);
    const { entry: later } = expectOk(await saveElsewhere(id, 'Drawer, edited'));

    await layoutAdapter.applyRemoteDelete(id, later.modifiedAt - 1);

    expect(useLayoutStore.getState().activeLayoutId).toBe(id);
    expect(entryIn(useLibraryStore.getState().library, id)).toBeDefined();
  });

  const folder = (folderId: string, parentId: string | null): LayoutFolder => ({
    id: folderId,
    name: folderId,
    parentId,
    createdAt: 1,
    modifiedAt: 1,
  });

  /** Both tabs hold `other` in folder_2_b, which sits in folder_1_a. */
  const fileInNestedFolder = async (): Promise<void> => {
    library = {
      ...library,
      folders: [folder('folder_1_a', null), folder('folder_2_b', 'folder_1_a')],
      entries: library.entries.map((entry) =>
        entry.id === other ? { ...entry, folderId: 'folder_2_b' } : entry
      ),
    };
    expectOk(await saveLibrary(library));
    useLibraryStore.getState().setLibrary(library);
  };

  it('lifts a layout that the other tab saved out of a folder deleted elsewhere', async () => {
    await fileInNestedFolder();
    const { entry: later } = expectOk(await saveElsewhere(other, 'Shelf, edited'));

    await folderAdapter.applyRemoteDelete('folder_2_b');

    const lifted = { ...later, folderId: 'folder_1_a' };
    expect(entryIn(await loadLibraryAsync(), other)).toEqual(lifted);
    expect(entryIn(useLibraryStore.getState().library, other)).toEqual(lifted);
  });

  it('lifts a layout once when both tabs pull the delete of its folder', async () => {
    await fileInNestedFolder();
    const lifted = liftContents(library, folder('folder_2_b', 'folder_1_a'), null).library;
    const inOtherTab = { ...lifted, folders: [folder('folder_1_a', null)] };
    expectOk(await saveLibrary(inOtherTab));

    await folderAdapter.applyRemoteDelete('folder_2_b');

    for (const held of [await loadLibraryAsync(), useLibraryStore.getState().library]) {
      expect(held?.folders).toEqual(inOtherTab.folders);
      expect(held?.entries).toEqual(inOtherTab.entries);
    }
  });

  it('leaves a layout in the parent folder when the other tab pulled the same save first', async () => {
    await fileInNestedFolder();
    const pulled = createdAt() + 1000;
    const inOtherTab: LayoutLibrary = {
      ...library,
      folders: [folder('folder_1_a', null)],
      entries: library.entries.map((entry) =>
        entry.id === other ? { ...entry, modifiedAt: pulled, folderId: 'folder_1_a' } : entry
      ),
    };
    expectOk(await saveLibrary(inOtherTab));

    await layoutAdapter.applyRemote({
      id: other,
      payload: { ...named('Shelf'), folderId: 'folder_2_b' },
      modifiedAt: pulled,
      schemaVersion: LAYOUT_SCHEMA_VERSION,
    });

    expect(entryIn(await loadLibraryAsync(), other)?.folderId).toBe('folder_1_a');
    expect(entryIn(useLibraryStore.getState().library, other)?.folderId).toBe('folder_1_a');
  });

  it('keeps the folder that a pulled layout names before that folder arrives', async () => {
    await fileInNestedFolder();

    await layoutAdapter.applyRemote({
      id: other,
      payload: { ...named('Shelf'), folderId: 'folder_3_c' },
      modifiedAt: createdAt() + 1000,
      schemaVersion: LAYOUT_SCHEMA_VERSION,
    });

    expect(entryIn(await loadLibraryAsync(), other)?.folderId).toBe('folder_3_c');
    expect(entryIn(useLibraryStore.getState().library, other)?.folderId).toBe('folder_3_c');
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
    expect(entryIn(useLibraryStore.getState().library, other)).toEqual(later);
  });
});
