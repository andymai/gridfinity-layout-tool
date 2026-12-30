// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  saveLayoutSync,
  loadLayoutSync,
  loadLayoutAsync,
  clearAllAppData,
  clearStoredLayouts,
  deleteLayoutSync,
  deleteLayoutWithEntry,
  saveLayoutWithMetadata,
  saveLibrary,
  loadLibrary,
  migrateFromLegacyStorage,
  initializeLayoutLibrary,
  getLayoutStorageKey,
} from '@/core/storage';
import { createDefaultLayout } from '@/core/constants';
import { ok } from '@/core/result';
import type { Layout, LayoutId, LayoutLibrary, LayoutEntry } from '@/core/types';
import { layoutId, binId, gridUnits, heightUnits } from '@/core/types';
import * as indexedDBBackend from '@/core/storage/backends/indexedDB';
import * as backend from '@/core/storage/backend';
import { runDataClear } from '@/core/storage/clearAppData';
import { _resetAppDataCleared } from '@/core/storage/dataCleared';
import { clearLastSignedInUserId, persistLastSignedInUserId } from '@/core/sync/lastSignedInUser';
import { expectErr, expectOk } from '@/test/testUtils';
import {
  _setLibrarySeededThisLoad,
  reconcileLibraryAsync,
  wasLibrarySeededThisLoad,
} from './LayoutService';

const { clearAllData: clearIndexedDB, closeDatabase } = indexedDBBackend;
const { resetStorageBackendCache } = backend;

const LIBRARY_STORAGE_KEY = 'gridfinity-library-v1';
const LEGACY_STORAGE_KEY = 'gridfinity-layout-v1';

function createTestLayout(name = 'Test Layout'): Layout {
  const layout = createDefaultLayout();
  layout.name = name;
  return layout;
}

function createTestLibrary(entryCount = 1): LayoutLibrary {
  const entries: LayoutEntry[] = [];
  for (let i = 0; i < entryCount; i++) {
    entries.push({
      id: layoutId(`layout-${i}`),
      name: `Test Layout ${i}`,
      createdAt: Date.now(),
      modifiedAt: Date.now(),
      preview: {
        drawerWidth: gridUnits(10),
        drawerDepth: gridUnits(8),
        drawerHeight: heightUnits(12),
        binCount: i,
        layerCount: 1,
      },
    });
  }

  return {
    version: '1.0',
    activeLayoutId: entries[0]?.id || layoutId(''),
    settings: {},
    entries,
  };
}

describe('storage-library', () => {
  beforeEach(async () => {
    localStorage.clear();
    // Close DB and drain pending fire-and-forget writes before deleting
    closeDatabase();
    await new Promise((r) => setTimeout(r, 0));
    clearIndexedDB();
    resetStorageBackendCache();
  });

  afterEach(async () => {
    localStorage.clear();
    closeDatabase();
    await new Promise((r) => setTimeout(r, 0));
    clearIndexedDB();
    resetStorageBackendCache();
    vi.restoreAllMocks();
  });

  describe('getLayoutStorageKey', () => {
    it('returns prefixed key', () => {
      expect(getLayoutStorageKey('abc-123')).toBe('gridfinity-layout-abc-123');
    });
  });

  describe('saveLayoutSync', () => {
    it('saves layout to localStorage with correct key', () => {
      const layout = createTestLayout();

      saveLayoutSync('test-id', layout);

      const stored = localStorage.getItem('gridfinity-layout-test-id');
      expect(stored).not.toBeNull();
      expect(JSON.parse(stored!).name).toBe('Test Layout');
    });

    it('overwrites existing layout', () => {
      const layout1 = createTestLayout('First');
      const layout2 = createTestLayout('Second');

      saveLayoutSync('test-id', layout1);
      saveLayoutSync('test-id', layout2);

      const stored = JSON.parse(localStorage.getItem('gridfinity-layout-test-id')!);
      expect(stored.name).toBe('Second');
    });

    it('returns Err when storage quota exceeded', () => {
      // Mock localStorage.setItem to throw
      const mockSetItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
        throw new DOMException('QuotaExceededError');
      });

      const layout = createTestLayout();

      const result = saveLayoutSync('test-id', layout);
      expect(result).toEqual(
        expect.objectContaining({
          error: expect.objectContaining({ code: 'STORAGE_QUOTA_EXCEEDED' }),
        })
      );

      mockSetItem.mockRestore();
    });
  });

  describe('loadLayoutSync', () => {
    it('loads and returns layout', () => {
      const layout = createTestLayout('My Layout');
      saveLayoutSync('test-id', layout);

      const loaded = loadLayoutSync('test-id');

      expect(loaded).not.toBeNull();
      expect(loaded!.name).toBe('My Layout');
    });

    it('returns null for non-existent id', () => {
      const loaded = loadLayoutSync('non-existent');

      expect(loaded).toBeNull();
    });

    it('returns null for corrupted JSON', () => {
      localStorage.setItem('gridfinity-layout-corrupt', 'not valid json {{{');

      const loaded = loadLayoutSync('corrupt');

      expect(loaded).toBeNull();
    });

    it('returns null for invalid layout structure', () => {
      // Missing required fields
      localStorage.setItem(
        'gridfinity-layout-invalid',
        JSON.stringify({
          version: '1.0',
          name: 'Invalid',
          // Missing drawer, layers, categories, bins
        })
      );

      const loaded = loadLayoutSync('invalid');

      expect(loaded).toBeNull();
    });

    it('migrates old layout format', () => {
      // Old format without gridUnitMm
      const oldLayout = {
        version: '1.0',
        name: 'Old Layout',
        drawer: { width: 10, depth: 8, height: 12 },
        categories: [{ id: 'cat1', name: 'Test', color: '#fff' }],
        layers: [{ id: 'layer1', name: 'Layer 1', height: 3 }],
        bins: [],
        // Missing gridUnitMm, heightUnitMm, printBedSize
      };
      localStorage.setItem('gridfinity-layout-old', JSON.stringify(oldLayout));

      const loaded = loadLayoutSync('old');

      expect(loaded).not.toBeNull();
      expect(loaded!.gridUnitMm).toBe(42); // Default value
      expect(loaded!.heightUnitMm).toBe(7); // Default value
    });
  });

  describe('deleteLayoutSync', () => {
    it('removes layout from localStorage', () => {
      const layout = createTestLayout();
      saveLayoutSync('test-id', layout);

      deleteLayoutSync('test-id');

      expect(localStorage.getItem('gridfinity-layout-test-id')).toBeNull();
    });

    it('does not throw for non-existent id', () => {
      expect(() => deleteLayoutSync('non-existent')).not.toThrow();
    });
  });

  describe('saveLibrary', () => {
    it('returns Ok result on successful save', async () => {
      const library = createTestLibrary(2);

      const result = await saveLibrary(library);
      expect(result).toEqual({ ok: true, value: undefined });
    });

    it('does not throw when called normally', async () => {
      const library = createTestLibrary();

      const result = await saveLibrary(library);
      expect(result.ok).toBe(true);
    });

    it('returns Err result when IndexedDB save fails', async () => {
      const indexedDBBackend = await import('@/core/storage/backends/indexedDB');
      vi.spyOn(indexedDBBackend, 'saveLibraryIndex').mockRejectedValueOnce(
        new Error('IndexedDB failure')
      );

      const library = createTestLibrary();
      const result = await saveLibrary(library);

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe('STORAGE_UNAVAILABLE');
      }
    });
  });

  describe('loadLibrary', () => {
    it('loads and returns library', () => {
      const library = createTestLibrary(3);
      // Also save the layouts themselves so orphan cleanup doesn't remove them
      library.entries.forEach((entry) => {
        saveLayoutSync(entry.id, createTestLayout(entry.name));
      });
      // Write directly to localStorage since saveLibrary now writes to IndexedDB async
      window.localStorage.setItem(LIBRARY_STORAGE_KEY, JSON.stringify(library));

      const loaded = loadLibrary();

      expect(loaded).not.toBeNull();
      expect(loaded!.entries).toHaveLength(3);
    });

    it('returns null for non-existent library', () => {
      const loaded = loadLibrary();

      expect(loaded).toBeNull();
    });

    it('returns null for corrupted JSON', () => {
      localStorage.setItem(LIBRARY_STORAGE_KEY, 'invalid json');

      const loaded = loadLibrary();

      expect(loaded).toBeNull();
    });

    it('returns null for invalid library structure', () => {
      localStorage.setItem(
        LIBRARY_STORAGE_KEY,
        JSON.stringify({
          // Missing required fields
          entries: [],
        })
      );

      const loaded = loadLibrary();

      expect(loaded).toBeNull();
    });

    it('returns all entries even if layouts are missing (orphan cleanup is deferred)', () => {
      const library = createTestLibrary(3);
      // Only save layout for first entry — loadLibrary no longer filters orphans
      saveLayoutSync('layout-0', createTestLayout('Layout 0'));
      window.localStorage.setItem(LIBRARY_STORAGE_KEY, JSON.stringify(library));

      const loaded = loadLibrary();

      // loadLibrary now only validates structure, does not check layout existence
      expect(loaded).not.toBeNull();
      expect(loaded!.entries).toHaveLength(3);
    });

    it('preserves activeLayoutId even if layout data is missing', () => {
      const library = createTestLibrary(3);
      library.activeLayoutId = layoutId('layout-2');
      window.localStorage.setItem(LIBRARY_STORAGE_KEY, JSON.stringify(library));

      const loaded = loadLibrary();

      expect(loaded).not.toBeNull();
      expect(loaded!.activeLayoutId).toBe('layout-2');
    });

    it('returns library even when no layout data exists', () => {
      const library = createTestLibrary(3);
      // Don't save any layout data — loadLibrary only validates structure
      window.localStorage.setItem(LIBRARY_STORAGE_KEY, JSON.stringify(library));

      const loaded = loadLibrary();

      // loadLibrary validates structure only; orphan cleanup is in reconcileLibraryAsync
      expect(loaded).not.toBeNull();
      expect(loaded!.entries).toHaveLength(3);
    });
  });

  describe('migrateFromLegacyStorage', () => {
    it('returns null if no legacy layout', async () => {
      const result = await migrateFromLegacyStorage();

      expect(result).toBeNull();
    });

    it('migrates valid legacy layout to library', async () => {
      const legacyLayout = createTestLayout('Legacy Layout');
      localStorage.setItem(LEGACY_STORAGE_KEY, JSON.stringify(legacyLayout));

      const library = await migrateFromLegacyStorage();

      expect(library).not.toBeNull();
      expect(library!.entries).toHaveLength(1);
      expect(library!.entries[0].name).toBe('Legacy Layout');
    });

    it('removes legacy key after migration', async () => {
      const legacyLayout = createTestLayout();
      localStorage.setItem(LEGACY_STORAGE_KEY, JSON.stringify(legacyLayout));

      await migrateFromLegacyStorage();

      expect(localStorage.getItem(LEGACY_STORAGE_KEY)).toBeNull();
    });

    it('saves migrated layout under new key', async () => {
      const legacyLayout = createTestLayout('Legacy');
      localStorage.setItem(LEGACY_STORAGE_KEY, JSON.stringify(legacyLayout));

      const library = await migrateFromLegacyStorage();

      // Should be able to load it with new system
      const loaded = loadLayoutSync(library!.activeLayoutId);
      expect(loaded).not.toBeNull();
      expect(loaded!.name).toBe('Legacy');
    });

    it('returns null for corrupted legacy layout', async () => {
      localStorage.setItem(LEGACY_STORAGE_KEY, 'not valid json');

      const result = await migrateFromLegacyStorage();

      expect(result).toBeNull();
    });

    it('rolls back the blob and keeps legacy key intact when library save fails', async () => {
      // Regression review: previously the library was written
      // first, leaving a persisted library whose activeLayoutId pointed at
      // a non-existent blob if the library save succeeded but the blob
      // failed — or, in the reverse ordering, orphan blobs accumulating on
      // every retry when library saves kept failing. The atomic sequence
      // writes blob first, then library, and rolls back the blob on library
      // failure. Legacy key stays authoritative until both writes succeed.
      const legacyLayout = createTestLayout('Legacy Layout');
      localStorage.setItem(LEGACY_STORAGE_KEY, JSON.stringify(legacyLayout));

      const indexedDBBackend = await import('@/core/storage/backends/indexedDB');
      vi.spyOn(indexedDBBackend, 'updateLibraryIndex').mockRejectedValueOnce(
        new Error('Library save failed')
      );

      const result = await migrateFromLegacyStorage();

      expect(result).toBeNull();
      // Legacy key must remain intact for clean retry on next launch.
      expect(localStorage.getItem(LEGACY_STORAGE_KEY)).not.toBeNull();
      // Every localStorage key beginning with the layout prefix is either
      // the legacy key itself or an orphan blob — there must be no orphans.
      const layoutKeys = Object.keys(localStorage).filter((k) =>
        k.startsWith('gridfinity-layout-')
      );
      // Only the legacy key (gridfinity-layout-v1) should remain.
      expect(layoutKeys.filter((k) => k !== LEGACY_STORAGE_KEY)).toHaveLength(0);
    });
  });

  describe('initializeLayoutLibrary', () => {
    beforeEach(() => {
      _setLibrarySeededThisLoad(false);
    });

    it('reports a seeded library only when it created the starting layout', async () => {
      expectOk(await initializeLayoutLibrary());
      expect(wasLibrarySeededThisLoad()).toBe(true);
    });

    it('does not report an existing library as seeded', async () => {
      const library = createTestLibrary(1);
      library.entries.forEach((entry) => saveLayoutSync(entry.id, createTestLayout(entry.name)));
      window.localStorage.setItem(LIBRARY_STORAGE_KEY, JSON.stringify(library));

      expectOk(await initializeLayoutLibrary());
      expect(wasLibrarySeededThisLoad()).toBe(false);
    });

    it('does not report a library migrated from legacy storage as seeded', async () => {
      localStorage.setItem(LEGACY_STORAGE_KEY, JSON.stringify(createTestLayout('Legacy Layout')));

      const result = expectOk(await initializeLayoutLibrary());
      expect(result.library.entries[0]?.name).toBe('Legacy Layout');
      expect(wasLibrarySeededThisLoad()).toBe(false);
    });

    it('returns existing library if present', async () => {
      const library = createTestLibrary(2);
      library.entries.forEach((entry) => {
        saveLayoutSync(entry.id, createTestLayout(entry.name));
      });
      window.localStorage.setItem(LIBRARY_STORAGE_KEY, JSON.stringify(library));

      const result = expectOk(await initializeLayoutLibrary());

      expect(result.library.entries).toHaveLength(2);
    });

    it('migrates from legacy storage if no library', async () => {
      const legacyLayout = createTestLayout('Migrated Layout');
      localStorage.setItem(LEGACY_STORAGE_KEY, JSON.stringify(legacyLayout));

      const result = expectOk(await initializeLayoutLibrary());

      expect(result.library.entries).toHaveLength(1);
      expect(result.library.entries[0].name).toBe('Migrated Layout');
      expect(result.activeLayout.name).toBe('Migrated Layout');
    });

    it('moves the index out of localStorage when the first two opens fail', async () => {
      const library = createTestLibrary(2);
      library.entries.forEach((entry) => saveLayoutSync(entry.id, createTestLayout(entry.name)));
      localStorage.setItem(LIBRARY_STORAGE_KEY, JSON.stringify(library));
      closeDatabase();
      resetStorageBackendCache();
      const open = vi.spyOn(indexedDB, 'open');
      for (let i = 0; i < 2; i++) {
        open.mockImplementationOnce(() => {
          throw new Error('Internal error opening backing store');
        });
      }

      const listId = 'aaaaaaaaaaaa';
      vi.spyOn(crypto, 'getRandomValues').mockImplementation((zeros) => zeros);

      const result = expectOk(await initializeLayoutLibrary());

      expect(result.library).toEqual({ ...library, listId });
      expect(await indexedDBBackend.loadLibraryIndex()).toEqual({ ...library, listId });
      expect(localStorage.getItem(LIBRARY_STORAGE_KEY)).toBeNull();
    });

    it('names each list that it moves out of localStorage anew', async () => {
      const library = createTestLibrary(1);
      saveLayoutSync(library.entries[0].id, createTestLayout('Layout 1'));
      const names: unknown[] = [];
      for (let start = 0; start < 2; start++) {
        await indexedDBBackend.clearAllData();
        localStorage.setItem(LIBRARY_STORAGE_KEY, JSON.stringify(library));
        names.push(expectOk(await initializeLayoutLibrary()).library.listId);
      }

      expect(names).toEqual([expect.any(String), expect.any(String)]);
      expect(names[0]).not.toBe(names[1]);
    });

    it('removes the index from localStorage when the database already holds the same one', async () => {
      const library = createTestLibrary(1);
      saveLayoutSync(library.entries[0].id, createTestLayout('Layout 1'));
      await indexedDBBackend.saveLibraryIndex({ ...library, listId: 'moved-before' });
      localStorage.setItem(LIBRARY_STORAGE_KEY, JSON.stringify(library));
      closeDatabase();
      resetStorageBackendCache();
      const open = vi.spyOn(indexedDB, 'open');
      for (let i = 0; i < 2; i++) {
        open.mockImplementationOnce(() => {
          throw new Error('Internal error opening backing store');
        });
      }

      expectOk(await initializeLayoutLibrary());

      expect(await indexedDBBackend.loadLibraryIndex()).toMatchObject({ listId: 'moved-before' });
      expect(localStorage.getItem(LIBRARY_STORAGE_KEY)).toBeNull();
    });

    it('migrates from legacy storage over a stored index with no entries', async () => {
      const empty = { ...createTestLibrary(1), entries: [] };
      await indexedDBBackend.saveLibraryIndex(empty);
      localStorage.setItem(LEGACY_STORAGE_KEY, JSON.stringify(createTestLayout('Migrated Layout')));

      const { library, activeLayout } = expectOk(await initializeLayoutLibrary());

      expect(activeLayout.name).toBe('Migrated Layout');
      expect(await indexedDBBackend.loadLibraryIndex()).toEqual(library);
    });

    it('creates default library if nothing exists', async () => {
      const result = expectOk(await initializeLayoutLibrary());

      expect(result.library.entries).toHaveLength(1);
      expect(result.library.entries[0].name).toBe('Untitled layout');
      expect(result.activeLayout.name).toBe('Untitled layout');
    });

    it('recovers if active layout is missing', async () => {
      const library = createTestLibrary(2);
      // Only save the second layout, not the first (which is active)
      saveLayoutSync('layout-1', createTestLayout('Layout 1'));
      window.localStorage.setItem(LIBRARY_STORAGE_KEY, JSON.stringify(library));

      const result = expectOk(await initializeLayoutLibrary());

      // Should recover to the available layout
      expect(result.library.activeLayoutId).toBe('layout-1');
      expect(result.activeLayout.name).toBe('Layout 1');
    });

    it('creates fresh layout if all layouts are missing', async () => {
      const library = createTestLibrary(2);
      // Don't save any layouts, just the library index in localStorage
      window.localStorage.setItem(LIBRARY_STORAGE_KEY, JSON.stringify(library));

      const result = expectOk(await initializeLayoutLibrary());

      // initializeLayoutLibrary tries to load each layout, fails, and creates a recovered layout
      expect(result.activeLayout.name).toBe('Recovered layout');
      expect(result.library.entries.map((entry) => entry.id)).toEqual([
        'layout-0',
        'layout-1',
        result.library.activeLayoutId,
      ]);
    });

    it('saves recovered state to storage', async () => {
      // Start with nothing — initializeLayoutLibrary creates a fresh library
      const result = expectOk(await initializeLayoutLibrary());

      // The newly created layout is saved to IndexedDB (primary storage)
      const activeId = result.library.activeLayoutId;
      const loaded = await loadLayoutAsync(activeId);
      expect(loaded).not.toBeNull();
      expect(loaded!.name).toBe('Untitled layout');
    });

    describe('with three saved layouts, when storage fails at start', () => {
      const NAMES = ['Kitchen', 'Garage', 'Office'];
      let saved: LayoutLibrary;

      beforeEach(async () => {
        vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        saved = createTestLibrary(NAMES.length);
        for (const [i, name] of NAMES.entries()) {
          saved.entries[i].name = name;
          const key = getLayoutStorageKey(saved.entries[i].id);
          await indexedDBBackend.saveLayout(key, createTestLayout(name));
        }
        await indexedDBBackend.saveLibraryIndex(saved);
        closeDatabase();
        resetStorageBackendCache();
      });

      /** The next `times` opens of the database fail, and the ones after them succeed. */
      function failOpens(times: number): void {
        const open = vi.spyOn(indexedDB, 'open');
        for (let i = 0; i < times; i++) {
          open.mockImplementationOnce(() => {
            throw new Error('Internal error opening backing store');
          });
        }
      }

      function leaveOldIndexInLocalStorage(
        ids: string[],
        settings: LayoutLibrary['settings'] = {}
      ): void {
        const [entry] = saved.entries;
        const index: LayoutLibrary = {
          ...saved,
          settings,
          activeLayoutId: layoutId(ids[0]),
          entries: ids.map((id) => ({ ...entry, id: layoutId(id) })),
        };
        localStorage.setItem(LIBRARY_STORAGE_KEY, JSON.stringify(index));
      }

      function leaveLegacyLayout(): void {
        localStorage.setItem(LEGACY_STORAGE_KEY, JSON.stringify(createTestLayout('Legacy')));
      }

      it.each([1, 2, 3, 4])('opens the active layout after %i failed opens', async (times) => {
        failOpens(times);

        const { library, activeLayout } = expectOk(await initializeLayoutLibrary());

        expect(activeLayout.name).toBe('Kitchen');
        expect(library).toEqual(saved);
        expect(await indexedDBBackend.loadLibraryIndex()).toEqual(saved);
        expect(await indexedDBBackend.getAllLayoutIds()).toHaveLength(NAMES.length);
        expect(localStorage).toHaveLength(0);
        expect(wasLibrarySeededThisLoad()).toBe(false);
      });

      it.each([
        ['an old index', 1, LIBRARY_STORAGE_KEY, () => leaveOldIndexInLocalStorage(['layout-1'])],
        ['an old index', 2, LIBRARY_STORAGE_KEY, () => leaveOldIndexInLocalStorage(['layout-1'])],
        ['an old index', 3, LIBRARY_STORAGE_KEY, () => leaveOldIndexInLocalStorage(['layout-1'])],
        ['a legacy layout', 1, LEGACY_STORAGE_KEY, leaveLegacyLayout],
      ])('prefers the stored index to %s after %i failed opens', async (_, times, key, leave) => {
        leave();
        const left = localStorage.getItem(key);
        failOpens(times);

        const { library, activeLayout } = expectOk(await initializeLayoutLibrary());

        expect(activeLayout.name).toBe('Kitchen');
        expect(library).toEqual(saved);
        expect(await indexedDBBackend.loadLibraryIndex()).toEqual(saved);
        expect(Object.keys(localStorage)).toEqual([key]);
        expect(localStorage.getItem(key)).toBe(left);
      });

      it.each([
        ['nothing', () => undefined],
        ['an old index', () => leaveOldIndexInLocalStorage(['layout-0'])],
        ['an index of a missing layout', () => leaveOldIndexInLocalStorage(['gone'])],
        [
          'an index that opens another layout',
          () => leaveOldIndexInLocalStorage(['gone', 'layout-0']),
        ],
        ['an index with an orphan', () => leaveOldIndexInLocalStorage(['layout-0', 'gone'])],
        ['a legacy layout', leaveLegacyLayout],
      ])(
        'keeps every entry for any number of failed opens, with %s left over',
        async (_, leave) => {
          for (let times = 1; times <= 8; times++) {
            closeDatabase();
            resetStorageBackendCache();
            localStorage.clear();
            await indexedDBBackend.saveLibraryIndex(saved);
            closeDatabase();
            leave();
            failOpens(times);

            const started = await initializeLayoutLibrary();
            if (started.ok) await reconcileLibraryAsync(started.value.library);

            vi.mocked(indexedDB.open).mockRestore();
            const index = await indexedDBBackend.loadLibraryIndex();
            const ids = index?.entries.map((entry) => entry.id);
            expect(ids, `after ${times} failed opens`).toEqual(
              expect.arrayContaining(saved.entries.map((entry) => entry.id))
            );
          }
        }
      );

      describe('and the list is lost', () => {
        const lost = async (damaged?: unknown): Promise<void> => {
          const db = await indexedDBBackend.openLayoutDatabase();
          if (damaged === undefined) await db.delete('library', 'index');
          else await db.put('library', damaged, 'index');
        };

        const namesAfterStart = async (): Promise<string[]> => {
          const { library, activeLayout } = expectOk(await initializeLayoutLibrary());
          expect(await indexedDBBackend.loadLibraryIndex()).toEqual(library);
          const names = library.entries.map(({ name }) => name).sort();
          expect(names).toContain(activeLayout.name);
          return names;
        };

        const LISTED = [...NAMES].sort();

        it.each([
          ['gone', undefined],
          ['without entries', { version: '1.0' }],
          ['with a broken entry', { version: '1.0', activeLayoutId: 'a', entries: [null] }],
          ['no object', 'damaged'],
        ])('lists each stored layout when the list is %s', async (_, damaged) => {
          await lost(damaged);

          expect(await namesAfterStart()).toEqual(LISTED);
          expect(wasLibrarySeededThisLoad()).toBe(false);
        });

        it.each([1, 2, 3, 4])('lists each stored layout after %i failed opens', async (times) => {
          await lost();
          closeDatabase();
          failOpens(times);
          await initializeLayoutLibrary();
          vi.mocked(indexedDB.open).mockRestore();

          expect(await namesAfterStart()).toEqual(LISTED);
        });

        it.each([
          ['an old index', LISTED, () => leaveOldIndexInLocalStorage(['layout-0'])],
          ['a legacy layout', [...LISTED, 'Legacy'].sort(), leaveLegacyLayout],
          [
            'a layout that the database lacks',
            [...LISTED, 'Shed'],
            () => void saveLayoutSync('shed', createTestLayout('Shed')),
          ],
        ])('adds the stored layouts to %s in localStorage', async (_, names, leave) => {
          leave();
          await lost();

          expect(await namesAfterStart()).toEqual(names);
        });

        it('leaves out contents that cannot be read', async () => {
          const db = await indexedDBBackend.openLayoutDatabase();
          await db.put('layouts', 'damaged', getLayoutStorageKey('layout-1'));
          await lost();

          expect(await namesAfterStart()).toEqual(['Kitchen', 'Office']);
        });

        it.each([
          ['the device belongs to an account', 'ann'],
          ['the device has no note of an account', null],
        ])('lets the copy in the account win when %s', async (_, account) => {
          if (account) localStorage.setItem('gflt-last-signed-in-user', account);
          await lost();

          const { library } = expectOk(await initializeLayoutLibrary());

          expect(library.entries.map(({ modifiedAt }) => modifiedAt)).toEqual([1, 1, 1]);
          expect(library.entries.every(({ createdAt }) => createdAt > 1)).toBe(true);
        });

        it.each([
          ['Discard', () => runDataClear(clearStoredLayouts)],
          ['Delete all data', clearAllAppData],
        ])('starts with one empty layout after "%s"', async (_, clear) => {
          await clear();
          _resetAppDataCleared();

          expect(await namesAfterStart()).toEqual(['Untitled layout']);
        });

        it('lists a layout whose delete left its contents only once it came back', async () => {
          vi.spyOn(indexedDBBackend, 'deleteLayout').mockRejectedValueOnce(new Error('refused'));
          expectOk(await deleteLayoutWithEntry('layout-1', saved));
          expect(await indexedDBBackend.getAllLayoutIds()).toHaveLength(NAMES.length);
          await lost();
          expect(await namesAfterStart()).toEqual(['Kitchen', 'Office']);

          await indexedDBBackend.updateLibraryIndex(() => saved);
          await lost();
          expect(await namesAfterStart()).toEqual(LISTED);
        });

        it('leaves out the contents that a delete of an earlier version left behind', async () => {
          await indexedDBBackend.saveLayout(getLayoutStorageKey('old'), createTestLayout('Old'));
          await reconcileLibraryAsync(saved);
          await lost();

          expect(await namesAfterStart()).toEqual(LISTED);
        });

        const blockScanOfLocalStorage = (): void => {
          vi.spyOn(localStorage, 'length', 'get').mockImplementation(() => {
            throw new DOMException('The operation is insecure', 'SecurityError');
          });
        };

        it('lists each stored layout when the browser refuses to read localStorage', async () => {
          await lost();
          blockScanOfLocalStorage();

          expect(await namesAfterStart()).toEqual(LISTED);
        });

        it('leaves out old contents that it noted while localStorage was refused', async () => {
          await indexedDBBackend.saveLayout(getLayoutStorageKey('old'), createTestLayout('Old'));
          blockScanOfLocalStorage();
          await reconcileLibraryAsync(saved);
          await lost();

          expect(await namesAfterStart()).toEqual(LISTED);
        });

        it('lets the copy in the account win when storage did not take the account', async () => {
          vi.spyOn(localStorage, 'setItem').mockImplementationOnce(() => {
            throw new DOMException('full', 'QuotaExceededError');
          });
          persistLastSignedInUserId('ann');
          expect(localStorage.getItem('gflt-last-signed-in-user')).toBeNull();
          await lost();

          const { library } = expectOk(await initializeLayoutLibrary());
          clearLastSignedInUserId();

          expect(library.entries.map(({ modifiedAt }) => modifiedAt)).toEqual([1, 1, 1]);
        });

        const removeFromList = async (...ids: string[]): Promise<void> => {
          const entries = saved.entries.filter(({ id }) => !ids.includes(id));
          await indexedDBBackend.updateLibraryIndex(() => ({ ...saved, entries }));
        };

        it('leaves out a removed layout that an old index in localStorage lists', async () => {
          await removeFromList('layout-0');
          leaveOldIndexInLocalStorage(['layout-0', 'layout-1']);
          await lost();
          const { library } = expectOk(await initializeLayoutLibrary());
          expect(library.entries.map(({ id }) => id)).toEqual(['layout-1', 'layout-2']);
          expect(library.activeLayoutId).toBe('layout-1');

          await lost();
          expect(await namesAfterStart()).toEqual(['Garage', 'Office']);
        });

        it.each([0, 1, 2, 3])(
          'starts with one empty layout after %i failed opens when each layout was removed',
          async (times) => {
            const shed = { ...saved.entries[0], id: layoutId('shed') };
            await indexedDBBackend.updateLibraryIndex(() => saved);
            await indexedDBBackend.updateLibraryIndex(() => ({ ...saved, entries: [shed] }));
            leaveOldIndexInLocalStorage(['layout-0', 'layout-1']);
            await lost();
            closeDatabase();
            failOpens(times);

            await initializeLayoutLibrary();
            vi.mocked(indexedDB.open).mockRestore();

            expect(await namesAfterStart()).toEqual(['Untitled layout']);
          }
        );

        it('keeps a layout that only another tab lists when the cleanup writes the list', async () => {
          await indexedDBBackend.deleteLayout(getLayoutStorageKey('layout-1'));
          await lost();

          await reconcileLibraryAsync({ ...saved, entries: saved.entries.slice(0, 2) });

          const index = await indexedDBBackend.loadLibraryIndex();
          expect(index?.entries.map(({ name }) => name)).toEqual(['Kitchen', 'Office']);
        });
      });

      it('opens the stored layout, not an old copy, when the database opens late', async () => {
        leaveOldIndexInLocalStorage(['layout-0']);
        saveLayoutSync('layout-0', createTestLayout('Old kitchen'));
        failOpens(3);

        const { library, activeLayout } = expectOk(await initializeLayoutLibrary());

        expect(activeLayout.name).toBe('Kitchen');
        expect(library).toEqual(saved);
      });

      it.each([
        [
          'the connection is lost after the index is read',
          () => {
            const read = indexedDBBackend.loadLibraryIndex;
            vi.spyOn(indexedDBBackend, 'loadLibraryIndex').mockImplementationOnce(async () => {
              const index = await read();
              closeDatabase();
              failOpens(1);
              return index;
            });
          },
        ],
        [
          'the database is closed for the whole start',
          () => {
            leaveOldIndexInLocalStorage(['layout-0']);
            failOpens(4);
          },
        ],
      ])('does not save an old copy over the stored layout when %s', async (_, arrange) => {
        saveLayoutSync('layout-0', createTestLayout('Old kitchen'));
        arrange();

        const { library, activeLayout } = expectOk(await initializeLayoutLibrary());
        expect(activeLayout.name).toBe('Old kitchen');
        await indexedDBBackend.deleteLayout(getLayoutStorageKey('layout-2'));
        const orphan = { ...saved.entries[2], id: layoutId('gone') };
        await reconcileLibraryAsync({ ...library, entries: [...library.entries, orphan] });
        const refused = await saveLayoutWithMetadata('layout-0', activeLayout, library);

        expect(refused).toMatchObject({ ok: false, error: { code: 'STORAGE_NEWER_COPY' } });
        expect((await loadLayoutAsync('layout-0'))?.name).toBe('Kitchen');
        const index = await indexedDBBackend.loadLibraryIndex();
        expect(index?.entries).toEqual(expect.arrayContaining(saved.entries.slice(0, 2)));
      });

      it('adds only the recovered layout when it had to start from an old index', async () => {
        leaveOldIndexInLocalStorage(['gone'], { authorName: 'Old name' });
        failOpens(4);

        const { library, activeLayout } = expectOk(await initializeLayoutLibrary());

        expect(activeLayout.name).toBe('Recovered layout');
        const index = await indexedDBBackend.loadLibraryIndex();
        expect(index).toEqual(library);
        expect(index?.settings).toEqual(saved.settings);
        expect(index?.entries).toEqual([
          ...saved.entries,
          expect.objectContaining({ id: library.activeLayoutId, name: 'Recovered layout' }),
        ]);
      });

      it('does not undo a save that another tab makes while the start looks for a layout', async () => {
        await indexedDBBackend.deleteLayout(getLayoutStorageKey('layout-0'));
        const read = indexedDBBackend.loadLayout;
        vi.spyOn(indexedDBBackend, 'loadLayout').mockImplementation(async (key) => {
          const layout = await read(key);
          if (layout) {
            const entries = saved.entries.map((entry) =>
              entry.id === 'layout-1' ? { ...entry, modifiedAt: entry.modifiedAt + 1000 } : entry
            );
            await indexedDBBackend.saveLayout(key, createTestLayout('Saved in the other tab'));
            await indexedDBBackend.saveLibraryIndex({ ...saved, entries });
          }
          return layout;
        });

        const { library, activeLayout } = expectOk(await initializeLayoutLibrary());
        vi.mocked(indexedDBBackend.loadLayout).mockRestore();
        expect(activeLayout.name).toBe('Garage');
        const refused = await saveLayoutWithMetadata('layout-1', activeLayout, library);

        expect(refused).toMatchObject({ ok: false, error: { code: 'STORAGE_NEWER_COPY' } });
        expect((await loadLayoutAsync('layout-1'))?.name).toBe('Saved in the other tab');
      });

      it('opens the active layout and keeps every entry when only another database fails', async () => {
        const open = indexedDB.open.bind(indexedDB);
        vi.spyOn(indexedDB, 'open').mockImplementation((name, version) => {
          if (name === '__test__') throw new DOMException('No room', 'QuotaExceededError');
          return open(name, version);
        });

        const { library, activeLayout } = expectOk(await initializeLayoutLibrary());

        expect(activeLayout.name).toBe('Kitchen');
        expect(library).toEqual(saved);
        expect(await indexedDBBackend.loadLibraryIndex()).toEqual(saved);
      });

      it('adds the recovered layout to the index when no layout can be read', async () => {
        const read = vi.spyOn(backend, 'loadAsync').mockResolvedValue(null);

        const { library, activeLayout } = expectOk(await initializeLayoutLibrary());

        expect(activeLayout.name).toBe('Recovered layout');
        expect(library.entries.map((entry) => entry.name)).toEqual([...NAMES, 'Recovered layout']);
        expect(library.activeLayoutId).toBe(library.entries[3].id);
        expect(await indexedDBBackend.loadLibraryIndex()).toEqual(library);

        read.mockRestore();
        expect(await reconcileLibraryAsync(library)).toBeNull();
        expect((await loadLayoutAsync(saved.entries[0].id))?.name).toBe('Kitchen');
      });

      it('does not undo a save of the recovered layout when the index write runs twice', async () => {
        vi.spyOn(backend, 'loadAsync').mockResolvedValue(null);
        const update = indexedDBBackend.updateLibraryIndex;
        vi.spyOn(indexedDBBackend, 'updateLibraryIndex').mockImplementationOnce(async (next) => {
          const written = await update(next);
          if (!written) throw new Error('the start wrote no index');
          const { activeLayoutId, ...index } = written;
          const entries = index.entries.map((entry) =>
            entry.id === activeLayoutId ? { ...entry, modifiedAt: entry.modifiedAt + 1000 } : entry
          );
          await indexedDBBackend.saveLayout(
            getLayoutStorageKey(activeLayoutId),
            createTestLayout('Saved in the other tab')
          );
          await indexedDBBackend.saveLibraryIndex({ ...index, activeLayoutId, entries });
          return update(next);
        });

        const { library, activeLayout } = expectOk(await initializeLayoutLibrary());
        vi.mocked(backend.loadAsync).mockRestore();
        expect(activeLayout.name).toBe('Recovered layout');
        const refused = await saveLayoutWithMetadata(library.activeLayoutId, activeLayout, library);

        expect(refused).toMatchObject({ ok: false, error: { code: 'STORAGE_NEWER_COPY' } });
        expect((await loadLayoutAsync(library.activeLayoutId))?.name).toBe(
          'Saved in the other tab'
        );
      });

      it('leaves only the recovered layout once the cleanup finds that the others are gone', async () => {
        for (const { id } of saved.entries) {
          await indexedDBBackend.deleteLayout(getLayoutStorageKey(id));
        }

        const { library } = expectOk(await initializeLayoutLibrary());
        const cleaned = await reconcileLibraryAsync(library);

        expect(cleaned?.entries.map((entry) => entry.name)).toEqual(['Recovered layout']);
      });

      it('leaves the index as it is when a layout read is rejected', async () => {
        vi.spyOn(indexedDBBackend, 'loadLayout').mockRejectedValue(
          new DOMException('Connection to Indexed Database server lost', 'UnknownError')
        );

        expect(expectErr(await initializeLayoutLibrary())).toMatchObject({
          code: 'STORAGE_UNAVAILABLE',
          cause: { message: 'Connection to Indexed Database server lost' },
        });

        expect(await indexedDBBackend.loadLibraryIndex()).toEqual(saved);
      });

      it.each([
        ['the list is lost', () => undefined],
        ['the list is lost and an old index is left', () => leaveOldIndexInLocalStorage(['gone'])],
      ])('returns the error when the database refuses each write and %s', async (_, leave) => {
        leave();
        const db = await indexedDBBackend.openLayoutDatabase();
        await db.delete('library', 'index');
        const refused = new DOMException('Access refused', 'UnknownError');
        vi.spyOn(indexedDBBackend, 'saveLayoutAndIndex').mockRejectedValue(refused);
        vi.spyOn(indexedDBBackend, 'updateLibraryIndex').mockRejectedValue(refused);

        expect(expectErr(await initializeLayoutLibrary())).toMatchObject({
          code: 'STORAGE_UNAVAILABLE',
          cause: refused,
        });

        expect(await indexedDBBackend.getAllLayoutIds()).toEqual(
          expect.arrayContaining(saved.entries.map(({ id }) => getLayoutStorageKey(id)))
        );
      });

      it('returns the error when the list is lost and the second write of the index fails', async () => {
        const db = await indexedDBBackend.openLayoutDatabase();
        await db.delete('library', 'index');
        const refused = new DOMException('Access refused', 'UnknownError');
        vi.spyOn(indexedDBBackend, 'updateLibraryIndex').mockRejectedValue(refused);

        expect(expectErr(await initializeLayoutLibrary())).toMatchObject({ cause: refused });
      });
    });
  });

  describe('in a browser without IndexedDB', () => {
    beforeEach(async () => {
      await clearIndexedDB();
      closeDatabase();
      _setLibrarySeededThisLoad(false);
      vi.stubGlobal('indexedDB', undefined);
    });

    afterEach(() => {
      vi.unstubAllGlobals();
      _setLibrarySeededThisLoad(false);
    });

    it('opens a starting layout, and opens the edited copy of it at the next start', async () => {
      const first = expectOk(await initializeLayoutLibrary());
      expect(wasLibrarySeededThisLoad()).toBe(true);
      const { activeLayoutId } = first.library;

      const edited = { ...first.activeLayout, name: 'Workshop' };
      const saved = await saveLayoutWithMetadata(activeLayoutId, edited, first.library);
      expect(expectErr(saved).code).toBe('STORAGE_UNAVAILABLE');

      const second = expectOk(await initializeLayoutLibrary());
      expect(second.library.activeLayoutId).toBe(activeLayoutId);
      expect(second.library.entries).toHaveLength(1);
      expect(second.activeLayout.name).toBe('Workshop');
    });

    it('opens the library in localStorage and leaves each stored item as it is', async () => {
      const library = createTestLibrary(2);
      for (const { id, name } of library.entries) saveLayoutSync(id, createTestLayout(name));
      localStorage.setItem(LIBRARY_STORAGE_KEY, JSON.stringify(library));
      const before = Object.entries(localStorage);

      const started = expectOk(await initializeLayoutLibrary());

      expect(started.library.entries.map(({ id }) => id)).toEqual(['layout-0', 'layout-1']);
      expect(started.activeLayout.name).toBe('Test Layout 0');
      expect(before).toHaveLength(3);
      expect(Object.entries(localStorage)).toEqual(before);
    });

    it('opens the legacy layout and keeps its key', async () => {
      const legacy = JSON.stringify(createTestLayout('Legacy'));
      localStorage.setItem(LEGACY_STORAGE_KEY, legacy);

      expect(expectOk(await initializeLayoutLibrary()).activeLayout.name).toBe('Legacy');
      expect(wasLibrarySeededThisLoad()).toBe(false);
      expect(localStorage.getItem(LEGACY_STORAGE_KEY)).toBe(legacy);
    });

    async function editAtStart(name: string): Promise<LayoutId> {
      const { library, activeLayout } = expectOk(await initializeLayoutLibrary());
      await saveLayoutWithMetadata(library.activeLayoutId, { ...activeLayout, name }, library);
      return library.activeLayoutId;
    }

    it('opens the edited copy of the legacy layout once the database is back', async () => {
      localStorage.setItem(LEGACY_STORAGE_KEY, JSON.stringify(createTestLayout('Legacy')));
      const id = await editAtStart('Edited');
      vi.unstubAllGlobals();

      const started = expectOk(await initializeLayoutLibrary());

      expect(started.library.entries.map((entry) => entry.id)).toEqual([id]);
      expect(started.activeLayout.name).toBe('Edited');
    });

    it('adds the layout made here to the stored library once the database is back', async () => {
      vi.unstubAllGlobals();
      const stored = createTestLibrary(1);
      await backend.saveAsync(getLayoutStorageKey('layout-0'), createTestLayout('Stored'));
      await saveLibrary(stored);
      closeDatabase();
      resetStorageBackendCache();
      vi.stubGlobal('indexedDB', undefined);
      const id = await editAtStart('Made here');
      vi.unstubAllGlobals();

      const started = expectOk(await initializeLayoutLibrary());
      expect(started.activeLayout.name).toBe('Stored');
      expect(started.library.entries.map((entry) => entry.id)).toEqual(['layout-0', id]);
      expect((await loadLayoutAsync(id))?.name).toBe('Made here');

      expectOk(await deleteLayoutWithEntry(id, started.library));
      const next = expectOk(await initializeLayoutLibrary());
      expect(next.library.entries.map((entry) => entry.id)).toEqual(['layout-0']);
    });

    it('does not list a layout that an earlier failed start left behind', async () => {
      saveLayoutSync('left-behind', createTestLayout('Left behind'));

      const { library } = expectOk(await initializeLayoutLibrary());

      expect(library.entries.map((entry) => entry.id)).not.toContain('left-behind');
      expect(loadLayoutSync('left-behind')?.name).toBe('Left behind');
    });

    it('returns the error when localStorage does not take the starting layout', async () => {
      vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
        throw new DOMException('QuotaExceededError');
      });

      expect(expectErr(await initializeLayoutLibrary()).code).toBe('STORAGE_QUOTA_EXCEEDED');
    });

    it('saves and reads layouts in localStorage', async () => {
      const layout = createTestLayout('Kitchen');

      expect(await backend.getStorageBackend()).toBe('localstorage');
      expect(await backend.saveAsync('gridfinity-layout-a', layout)).toEqual(ok(undefined));

      expect(localStorage.getItem('gridfinity-layout-a')).toBe(JSON.stringify(layout));
      expect(await backend.loadAsync('gridfinity-layout-a')).toEqual(layout);
    });
  });

  describe('concurrent access simulation', () => {
    it('handles rapid save/load cycles', () => {
      const layouts: Layout[] = [];
      for (let i = 0; i < 10; i++) {
        layouts.push(createTestLayout(`Layout ${i}`));
      }

      // Rapid saves
      layouts.forEach((layout, i) => {
        saveLayoutSync(`rapid-${i}`, layout);
      });

      // Rapid loads
      const loaded = layouts.map((_, i) => loadLayoutSync(`rapid-${i}`));

      // All should be loaded correctly
      loaded.forEach((layout, i) => {
        expect(layout).not.toBeNull();
        expect(layout!.name).toBe(`Layout ${i}`);
      });
    });

    it('handles interleaved operations', () => {
      const layout1 = createTestLayout('Layout 1');
      const layout2 = createTestLayout('Layout 2');

      // Interleaved operations
      saveLayoutSync('id-1', layout1);
      const loaded1 = loadLayoutSync('id-1');
      saveLayoutSync('id-2', layout2);
      deleteLayoutSync('id-1');
      const loaded1After = loadLayoutSync('id-1');
      const loaded2 = loadLayoutSync('id-2');

      expect(loaded1).not.toBeNull();
      expect(loaded1After).toBeNull();
      expect(loaded2).not.toBeNull();
    });
  });

  describe('edge cases', () => {
    it('handles special characters in layout ID', () => {
      const layout = createTestLayout('Special');
      const specialId = 'id-with-special_chars.and-dots';

      saveLayoutSync(specialId, layout);
      const loaded = loadLayoutSync(specialId);

      expect(loaded).not.toBeNull();
      expect(loaded!.name).toBe('Special');
    });

    it('handles very long layout ID', () => {
      const layout = createTestLayout('Long ID');
      const longId = 'a'.repeat(200);

      saveLayoutSync(longId, layout);
      const loaded = loadLayoutSync(longId);

      expect(loaded).not.toBeNull();
      expect(loaded!.name).toBe('Long ID');
    });

    it('handles empty string layout ID', () => {
      const layout = createTestLayout('Empty ID');

      saveLayoutSync('', layout);
      const loaded = loadLayoutSync('');

      expect(loaded).not.toBeNull();
      expect(loaded!.name).toBe('Empty ID');
    });

    it('handles layout with many bins', () => {
      const layout = createTestLayout('Many Bins');
      // Use actual layer and category IDs from the layout
      const layerId = layout.layers[0].id;
      const categoryId = layout.categories[0].id;

      // Expand drawer to fit 100 bins (10x10 grid)
      layout.drawer = { width: gridUnits(10), depth: gridUnits(10), height: heightUnits(12) };

      layout.bins = [];
      for (let i = 0; i < 100; i++) {
        layout.bins.push({
          id: binId(`bin-${i}`),
          x: gridUnits(i % 10),
          y: gridUnits(Math.floor(i / 10)),
          width: gridUnits(1),
          depth: gridUnits(1),
          height: heightUnits(3),
          layerId,
          category: categoryId,
          label: `Bin ${i}`,
          notes: '',
        });
      }

      saveLayoutSync('many-bins', layout);
      const loaded = loadLayoutSync('many-bins');

      expect(loaded).not.toBeNull();
      expect(loaded!.bins).toHaveLength(100);
    });

    it('preserves library settings through save/load cycle', () => {
      const library = createTestLibrary(2);
      library.settings = { authorName: 'Test Author' };
      library.entries.forEach((entry) => {
        saveLayoutSync(entry.id, createTestLayout(entry.name));
      });
      window.localStorage.setItem(LIBRARY_STORAGE_KEY, JSON.stringify(library));

      const loaded = loadLibrary();

      expect(loaded).not.toBeNull();
      expect(loaded!.settings.authorName).toBe('Test Author');
    });

    it('handles library with single entry correctly', () => {
      const library = createTestLibrary(1);
      saveLayoutSync('layout-0', createTestLayout('Only Layout'));
      window.localStorage.setItem(LIBRARY_STORAGE_KEY, JSON.stringify(library));

      const loaded = loadLibrary();

      expect(loaded).not.toBeNull();
      expect(loaded!.entries).toHaveLength(1);
      expect(loaded!.activeLayoutId).toBe('layout-0');
    });

    it('handles layout with unicode characters in name', () => {
      const layout = createTestLayout('レイアウト 🎨 émoji');

      saveLayoutSync('unicode', layout);
      const loaded = loadLayoutSync('unicode');

      expect(loaded).not.toBeNull();
      expect(loaded!.name).toBe('レイアウト 🎨 émoji');
    });

    it('handles layout with clearanceHeight on bins', () => {
      const layout = createTestLayout('Clearance');
      const layerId = layout.layers[0].id;
      const categoryId = layout.categories[0].id;

      layout.bins = [
        {
          id: binId('bin-1'),
          x: gridUnits(0),
          y: gridUnits(0),
          width: gridUnits(2),
          depth: gridUnits(2),
          height: heightUnits(3),
          layerId,
          category: categoryId,
          label: '',
          notes: '',
          clearanceHeight: heightUnits(5),
        },
      ];

      saveLayoutSync('clearance', layout);
      const loaded = loadLayoutSync('clearance');

      expect(loaded).not.toBeNull();
      expect(loaded!.bins[0].clearanceHeight).toBe(5);
    });
  });
});
