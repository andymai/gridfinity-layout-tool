import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createLayoutEntry, deleteLayoutWithEntry } from './LayoutManager';
import {
  getLayoutStorageKey,
  loadLayoutAsync,
  loadLibraryAsync,
  reconcileLibraryAsync,
} from './LayoutService';
import * as indexedDBBackend from './backends/indexedDB';
import { saveLayout } from './backends/localStorage';
import { createDefaultLayout } from '@/core/constants';
import { expectOk } from '@/test/testUtils';
import { layoutId } from '@/core/types';
import type { LayoutLibrary } from '@/core/types';

const { clearAllData, deleteLayout, saveLibraryIndex } = indexedDBBackend;

const EMPTY: LayoutLibrary = {
  version: '1.0',
  activeLayoutId: '' as LayoutLibrary['activeLayoutId'],
  settings: {},
  entries: [],
};

describe('reconcileLibraryAsync', () => {
  beforeEach(async () => {
    localStorage.clear();
    await clearAllData();
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  async function twoLayouts() {
    const first = expectOk(await createLayoutEntry(createDefaultLayout(), EMPTY));
    const second = expectOk(await createLayoutEntry(createDefaultLayout(), first.library));
    await deleteLayout(getLayoutStorageKey(first.layoutId));
    return { library: second.library, first: first.layoutId, second: second.layoutId };
  }

  it('keeps a layout that only localStorage holds, which still opens', async () => {
    const { library, first } = await twoLayouts();
    expectOk(saveLayout(getLayoutStorageKey(first), createDefaultLayout()));

    expect(await reconcileLibraryAsync(library)).toBeNull();
    expect(await loadLayoutAsync(first)).not.toBeNull();
  });

  it('removes a layout that no storage holds', async () => {
    const { library, second } = await twoLayouts();
    const cleaned = await reconcileLibraryAsync(library);
    expect(cleaned?.entries.map((entry) => entry.id)).toEqual([second]);
  });

  /** A page that opened `second`, and missed `third` and every later save. */
  async function pageBehindTheIndex() {
    const { library, first, ...rest } = await twoLayouts();
    const second = layoutId(rest.second);
    const third = expectOk(
      await createLayoutEntry(createDefaultLayout(), library, { activate: true })
    );
    const page: LayoutLibrary = {
      ...library,
      activeLayoutId: second,
      entries: library.entries.map((entry) => ({ ...entry, modifiedAt: 1 })),
    };
    const kept = third.library.entries.filter((entry) => entry.id !== first);
    return { page, kept, second, third: layoutId(third.layoutId) };
  }

  it('gives the page the stored index, with its own entry of the open layout', async () => {
    const { page, kept, second } = await pageBehindTheIndex();

    const cleaned = await reconcileLibraryAsync(page);

    expect((await loadLibraryAsync())?.entries).toEqual(kept);
    expect(cleaned?.activeLayoutId).toBe(second);
    expect(cleaned?.entries).toEqual(
      kept.map((entry) => (entry.id === second ? { ...entry, modifiedAt: 1 } : entry))
    );
  });

  it('keeps a layout of another tab when the page deletes one after the cleanup', async () => {
    const { page, second, third } = await pageBehindTheIndex();
    const cleaned = await reconcileLibraryAsync(page);
    if (!cleaned) throw new Error('the cleanup must remove the orphan');

    expectOk(await deleteLayoutWithEntry(second, cleaned));

    expect((await loadLibraryAsync())?.entries.map((entry) => entry.id)).toEqual([third]);
  });

  it('keeps the open layout in the page when the stored index no longer has it', async () => {
    const { page, kept, second, third } = await pageBehindTheIndex();
    await saveLibraryIndex({
      ...page,
      activeLayoutId: third,
      entries: kept.filter((entry) => entry.id !== second),
    });

    const cleaned = await reconcileLibraryAsync({ ...page, activeLayoutId: second });

    expect(cleaned?.activeLayoutId).toBe(second);
    expect(cleaned?.entries.map((entry) => entry.id)).toEqual([third, second]);
    expect((await loadLibraryAsync())?.entries.map((entry) => entry.id)).toEqual([third]);
  });

  it('cleans the library of the page when the index cannot be written', async () => {
    const { page, second } = await pageBehindTheIndex();
    vi.spyOn(indexedDBBackend, 'updateLibraryIndex').mockRejectedValue(new Error('closed'));

    const cleaned = await reconcileLibraryAsync(page);
    vi.mocked(indexedDBBackend.updateLibraryIndex).mockRestore();

    expect(cleaned?.entries.map((entry) => entry.id)).toEqual([second]);
  });

  it('writes the cleaned library when the stored index holds only orphans', async () => {
    const { library, first, second } = await twoLayouts();
    const [orphan] = library.entries.filter((entry) => entry.id === first);
    await saveLibraryIndex({ ...library, activeLayoutId: orphan.id, entries: [orphan] });

    await reconcileLibraryAsync(library);

    expect((await loadLibraryAsync())?.entries.map((entry) => entry.id)).toEqual([second]);
  });
});
