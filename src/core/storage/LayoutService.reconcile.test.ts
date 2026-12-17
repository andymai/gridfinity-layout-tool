import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createLayoutEntry } from './LayoutManager';
import { getLayoutStorageKey, loadLayoutAsync, reconcileLibraryAsync } from './LayoutService';
import { clearAllData, deleteLayout } from './backends/indexedDB';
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
});
