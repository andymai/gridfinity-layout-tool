// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  getLayoutStorageKey,
  initializeLayoutLibrary,
  reconcileLibraryAsync,
  saveLayoutSync,
  wasLibrarySeededThisLoad,
} from './LayoutService';
import { resetStorageBackendCache } from './backend';
import * as indexedDBBackend from './backends/indexedDB';
import { computePreview } from './preview';
import {
  LAYOUT_DB_NAME,
  LEGACY_STORAGE_KEY,
  LIBRARY_STORAGE_KEY,
  LIBRARY_STORE,
} from './storageKeys';
import { createDefaultLayout } from '@/core/constants';
import { layoutId } from '@/core/types';
import type { Layout, LayoutLibrary } from '@/core/types';
import {
  failNextTransaction,
  installIndexedDbFaults,
  loseNextCommit,
} from '@/test/indexedDbFaults';
import { expectOk } from '@/test/testUtils';

vi.mock('@/shared/analytics/posthog/eventsErrors', () => ({ captureException: vi.fn() }));

const { clearAllData, closeDatabase, loadLibraryIndex, saveLibraryIndex } = indexedDBBackend;

function named(name: string): Layout {
  return { ...createDefaultLayout(), name };
}

function libraryOf(ids: string[]): LayoutLibrary {
  return {
    version: '1.0',
    activeLayoutId: layoutId(ids[0]),
    settings: {},
    entries: ids.map((id) => ({
      id: layoutId(id),
      name: id,
      createdAt: 1,
      modifiedAt: 1,
      preview: computePreview(named(id)),
    })),
  };
}

/** The names that the app lists, and the open layout, after a start and its cleanup. */
async function start(): Promise<{ listed: string[]; opened: string }> {
  closeDatabase();
  resetStorageBackendCache();
  const { library, activeLayout } = expectOk(await initializeLayoutLibrary());
  const cleaned = await reconcileLibraryAsync(library);
  return {
    listed: (cleaned ?? library).entries.map((entry) => entry.name),
    opened: activeLayout.name,
  };
}

describe('a start that writes the library index and does not hear of the commit', () => {
  let uninstallFaults: () => void = () => undefined;

  beforeEach(async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    localStorage.clear();
    await clearAllData();
    uninstallFaults = installIndexedDbFaults();
  });

  afterEach(() => {
    uninstallFaults();
    vi.restoreAllMocks();
  });

  it.each([
    ['the second write works', () => undefined],
    ['the second write fails too', () => failNextTransaction(LAYOUT_DB_NAME)],
  ])('keeps the legacy layout when %s', async (_, onLost) => {
    localStorage.setItem(LEGACY_STORAGE_KEY, JSON.stringify(named('My drawer')));
    loseNextCommit(LAYOUT_DB_NAME, LIBRARY_STORE, onLost);

    const onlyMyDrawer = { listed: ['My drawer'], opened: 'My drawer' };
    expect(await start()).toEqual(onlyMyDrawer);
    expect(await start()).toEqual(onlyMyDrawer);
    expect(localStorage.getItem(LEGACY_STORAGE_KEY)).toBeNull();
  });

  it('keeps the layout of another tab that wrote the index in between', async () => {
    localStorage.setItem(LEGACY_STORAGE_KEY, JSON.stringify(named('My drawer')));
    const write = indexedDBBackend.updateLibraryIndex;
    vi.spyOn(indexedDBBackend, 'updateLibraryIndex').mockImplementationOnce(async (nextIndex) => {
      saveLayoutSync('other-tab', named('other-tab'));
      await saveLibraryIndex(libraryOf(['other-tab']));
      return write(nextIndex);
    });

    expect(await start()).toEqual({ listed: ['other-tab'], opened: 'other-tab' });
    expect(Object.keys(localStorage).sort()).toEqual(
      [LEGACY_STORAGE_KEY, getLayoutStorageKey('other-tab')].sort()
    );
  });

  it('keeps the starting layout that the database refused at first', async () => {
    vi.spyOn(indexedDBBackend, 'saveLayoutAndIndex').mockRejectedValueOnce(
      new DOMException('No room', 'QuotaExceededError')
    );
    loseNextCommit(LAYOUT_DB_NAME, LIBRARY_STORE);

    const onlyStarting = { listed: ['Untitled layout'], opened: 'Untitled layout' };
    expect(await start()).toEqual(onlyStarting);
    expect(wasLibrarySeededThisLoad()).toBe(true);
    expect(await start()).toEqual(onlyStarting);
  });

  it('reports a new library as seeded when its first write already stored it', async () => {
    loseNextCommit(LAYOUT_DB_NAME, LIBRARY_STORE);

    expect(await start()).toEqual({ listed: ['Untitled layout'], opened: 'Untitled layout' });
    expect(wasLibrarySeededThisLoad()).toBe(true);
  });

  it('removes the old index from localStorage once the database holds it', async () => {
    const library = libraryOf(['Kitchen', 'Garage']);
    for (const { id } of library.entries) saveLayoutSync(id, named(id));
    localStorage.setItem(LIBRARY_STORAGE_KEY, JSON.stringify(library));
    loseNextCommit(LAYOUT_DB_NAME, LIBRARY_STORE);
    const listId = 'aaaaaaaaaaaa';
    vi.spyOn(crypto, 'getRandomValues').mockImplementation((zeros) => zeros);

    expect(await start()).toEqual({ listed: ['Kitchen', 'Garage'], opened: 'Kitchen' });
    expect(await loadLibraryIndex()).toEqual({ ...library, listId });
    expect(localStorage.getItem(LIBRARY_STORAGE_KEY)).toBeNull();
  });
});
