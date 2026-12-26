import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createLayoutEntry } from './LayoutManager';
import {
  getLayoutStorageKey,
  loadLayoutAsync,
  loadLibraryAsync,
  reconcileLibraryAsync,
} from './LayoutService';
import { clearAllData, deleteLayout, saveLibraryIndex } from './backends/indexedDB';
import { saveLayout } from './backends/localStorage';
import { createDefaultLayout } from '@/core/constants';
import { expectOk } from '@/test/testUtils';
import type { LayoutLibrary } from '@/core/types';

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

  it('keeps the entries and times that only the stored index has', async () => {
    const { library, first, second } = await twoLayouts();
    const third = expectOk(
      await createLayoutEntry(createDefaultLayout(), library, { activate: true })
    );
    const old: LayoutLibrary = {
      ...library,
      entries: library.entries.map((entry) => ({ ...entry, modifiedAt: 1 })),
    };

    const cleaned = await reconcileLibraryAsync(old);

    expect(cleaned?.entries).toEqual([expect.objectContaining({ id: second, modifiedAt: 1 })]);
    const kept = third.library.entries.filter((entry) => entry.id !== first);
    expect((await loadLibraryAsync())?.entries).toEqual(kept);
  });

  it('writes the cleaned library when the stored index holds only orphans', async () => {
    const { library, first, second } = await twoLayouts();
    const [orphan] = library.entries.filter((entry) => entry.id === first);
    await saveLibraryIndex({ ...library, activeLayoutId: orphan.id, entries: [orphan] });

    await reconcileLibraryAsync(library);

    expect((await loadLibraryAsync())?.entries.map((entry) => entry.id)).toEqual([second]);
  });
});
