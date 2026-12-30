// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import type { PostHog } from 'posthog-js';
import { captureException } from '@/shared/analytics/posthog/eventsErrors';
import type * as PosthogInit from '@/shared/analytics/posthog/init';
import { whenPosthogReady } from '@/shared/analytics/posthog/init';
import {
  isIndexedDBAvailable,
  openLayoutDatabase,
  saveLayout,
  loadLayout,
  deleteLayout,
  getAllLayoutIds,
  clearAllData,
  closeDatabase,
  loadLibraryIndex,
  saveLayoutAndIndex,
  saveLibraryIndex,
  saveMlData,
  saveSnapshot,
  getSnapshotsByLayoutId,
  loadMlData,
  saveSharedWithMeEntries,
  loadSharedWithMeEntries,
  clearSharedWithMeEntries,
} from '@/core/storage/backends/indexedDB';
import { isReportedStorageError } from '@/core/storage/backends/openSingleton';
import type {
  Bin,
  CompressedSnapshot,
  Layout,
  LayoutLibrary,
  SharedWithMeEntry,
} from '@/core/types';
import { binId, categoryId, gridUnits, heightUnits, layerId, layoutId, mm } from '@/core/types';
import { _resetAppDataCleared, beginDataClear } from '@/core/storage/dataCleared';
import { createLayoutEntry, initializeLayoutLibrary } from '@/core/storage';
import { useLayoutStore, useLibraryStore } from '@/core/store';
import { layoutAdapter } from '@/core/sync/adapters/layoutAdapter';
import {
  createTestLayout as baseCreateTestLayout,
  createTestLibrary,
  expectOk,
  resetAllStores,
} from '@/test/testUtils';

vi.mock('@/shared/analytics/posthog/eventsErrors', () => ({ captureException: vi.fn() }));
vi.mock('@/shared/analytics/posthog/init', async (importOriginal) => ({
  ...(await importOriginal<typeof PosthogInit>()),
  whenPosthogReady: vi.fn(() => Promise.resolve(null)),
}));

// Test fixtures
function createTestLayout(overrides: Partial<Layout> = {}): Layout {
  return baseCreateTestLayout({
    layers: [{ id: layerId('layer-1'), name: 'Layer 1', height: heightUnits(3) }],
    categories: [{ id: categoryId('default'), name: 'Default', color: '#3b82f6' }],
    ...overrides,
  });
}

describe('indexedDB backend', () => {
  // Clean up before and after each test to ensure isolation
  beforeEach(async () => {
    closeDatabase();
  });

  afterEach(async () => {
    try {
      await clearAllData();
    } catch {
      // Ignore cleanup errors
    }
  });

  describe('saveSnapshot', () => {
    const snapshot: CompressedSnapshot = {
      id: 'a-1',
      layoutId: 'a',
      timestamp: 1,
      preview: {
        binCount: 0,
        layerCount: 1,
        drawerWidth: gridUnits(1),
        drawerDepth: gridUnits(1),
        drawerHeight: heightUnits(1),
      },
      compressedLayout: '',
    };

    afterEach(() => {
      vi.restoreAllMocks();
      vi.resetModules();
    });

    it('puts no snapshot back while a data clear runs', async () => {
      beginDataClear(false);
      await saveSnapshot(snapshot, 10);
      _resetAppDataCleared();
      expect(await getSnapshotsByLayoutId('a')).toEqual([]);
    });

    it('reports why the database did not open', async () => {
      vi.resetModules();
      const freshBackend = await import('@/core/storage/backends/indexedDB');
      const analytics = await import('@/shared/analytics/posthog/eventsErrors');
      const cause = new Error('Internal error opening backing store');
      vi.spyOn(indexedDB, 'open').mockImplementationOnce(() => {
        throw cause;
      });

      await expect(freshBackend.saveSnapshot(snapshot, 10)).rejects.toBe(cause);
      await vi.waitFor(() =>
        expect(analytics.captureException).toHaveBeenCalledExactlyOnceWith(cause, {
          source: 'indexeddb',
          idb_database: 'gridfinity-db',
          idb_step: 'open',
        })
      );
    });
  });

  it('puts no layout, library, label data or shared list back while a data clear runs', async () => {
    const layout = createTestLayout({ name: 'Late' });
    const library: LayoutLibrary = {
      version: '1.0',
      activeLayoutId: layoutId('late'),
      settings: {},
      entries: [],
    };
    beginDataClear(false);
    await saveLayout('late', layout);
    await saveLibraryIndex(library);
    await saveMlData('label-sizes', { screws: ['1x1'] });
    await saveSharedWithMeEntries([]);
    // As if it had written, because the page is about to start again.
    expect(await saveLayoutAndIndex('late', layout, () => library)).toBe(library);
    _resetAppDataCleared();
    expect(await getAllLayoutIds()).toEqual([]);
    expect(await loadLibraryIndex()).toBeNull();
    expect(await loadMlData('label-sizes')).toBeNull();
    expect(await loadSharedWithMeEntries()).toBeNull();
  });

  describe('isIndexedDBAvailable', () => {
    afterEach(() => {
      vi.unstubAllGlobals();
      vi.restoreAllMocks();
    });

    it('returns true when IndexedDB is available', async () => {
      const available = await isIndexedDBAvailable();
      expect(available).toBe(true);
    });

    it('returns false in a browser without IndexedDB', async () => {
      vi.stubGlobal('indexedDB', undefined);

      expect(await isIndexedDBAvailable()).toBe(false);
    });

    it('opens only the layout database, once for callers that ask together', async () => {
      const open = vi.spyOn(indexedDB, 'open');

      expect(await Promise.all([isIndexedDBAvailable(), isIndexedDBAvailable()])).toEqual([
        true,
        true,
      ]);
      expect(open.mock.calls.map(([name]) => name)).toEqual(['gridfinity-db']);
    });

    it('answers while a data clear runs in this tab', async () => {
      beginDataClear(false);

      const available = await isIndexedDBAvailable();

      _resetAppDataCleared();
      expect(available).toBe(true);
    });

    it('reports why the first open failed, and opens again for the next caller', async () => {
      const cause = new Error('Internal error opening backing store');
      const failWith = (error: Error) => (): never => {
        throw error;
      };
      vi.spyOn(indexedDB, 'open')
        .mockImplementationOnce(failWith(cause))
        .mockImplementationOnce(failWith(new Error('Still not open')));
      let startPosthog: (instance: PostHog | null) => void = () => undefined;
      const started = new Promise<PostHog | null>((resolve) => {
        startPosthog = resolve;
      });
      vi.mocked(whenPosthogReady).mockReturnValue(started);

      // The app reads the index first at start, before it asks for the backend.
      await expect(loadLibraryIndex()).rejects.toBe(cause);
      expect(await Promise.all([isIndexedDBAvailable(), isIndexedDBAvailable()])).toEqual([
        false,
        false,
      ]);
      expect(await isIndexedDBAvailable()).toBe(true);

      await vi.waitFor(() => expect(whenPosthogReady).toHaveBeenCalled());
      expect(captureException).not.toHaveBeenCalled();
      startPosthog(null);
      await vi.waitFor(() => expect(captureException).toHaveBeenCalled());
      expect(vi.mocked(captureException).mock.calls).toEqual([
        [cause, { source: 'indexeddb', idb_database: 'gridfinity-db', idb_step: 'open' }],
      ]);
    });
  });

  it('marks each failed open as reported, also after the one report of the page load', async () => {
    const causes = [new Error('first'), new Error('second')];
    const open = vi.spyOn(indexedDB, 'open');
    for (const cause of causes) {
      open.mockImplementationOnce(() => {
        throw cause;
      });
      expect(isReportedStorageError(cause)).toBe(false);
      await expect(loadLibraryIndex()).rejects.toBe(cause);
      expect(isReportedStorageError(cause)).toBe(true);
    }
    open.mockRestore();
  });

  describe('in a browser without IndexedDB', () => {
    afterEach(() => {
      vi.unstubAllGlobals();
      vi.restoreAllMocks();
      vi.resetModules();
    });

    it('rejects the library read without a report, and still reports a later open failure', async () => {
      vi.resetModules();
      const freshBackend = await import('@/core/storage/backends/indexedDB');
      const analytics = await import('@/shared/analytics/posthog/eventsErrors');
      vi.stubGlobal('indexedDB', undefined);
      Reflect.deleteProperty(globalThis, 'indexedDB');

      await expect(freshBackend.loadLibraryIndex()).rejects.toMatchObject({
        name: 'MissingDatabaseError',
      });

      vi.unstubAllGlobals();
      const cause = new Error('Internal error opening backing store');
      vi.spyOn(indexedDB, 'open').mockImplementationOnce(() => {
        throw cause;
      });
      await expect(freshBackend.loadLibraryIndex()).rejects.toBe(cause);
      await vi.waitFor(() => expect(analytics.captureException).toHaveBeenCalled());
      expect(vi.mocked(analytics.captureException).mock.calls.map(([error]) => error)).toEqual([
        cause,
      ]);
    });
  });

  describe('openLayoutDatabase', () => {
    it('opens and returns database instance', async () => {
      const db = await openLayoutDatabase();

      expect(db).toBeDefined();
      expect(db.name).toBe('gridfinity-db');
      expect(db.version).toBe(3);
    });

    it('creates layouts object store', async () => {
      const db = await openLayoutDatabase();

      expect(db.objectStoreNames.contains('layouts')).toBe(true);
    });

    it('creates library object store', async () => {
      const db = await openLayoutDatabase();

      expect(db.objectStoreNames.contains('library')).toBe(true);
    });

    it('returns cached instance on subsequent calls', async () => {
      const db1 = await openLayoutDatabase();
      const db2 = await openLayoutDatabase();

      expect(db1).toBe(db2);
    });
  });

  describe('saveLayout', () => {
    it('saves a layout to IndexedDB', async () => {
      const layout = createTestLayout({ name: 'Saved Layout' });

      await saveLayout('test-id-1', layout);

      // Verify by loading
      const loaded = await loadLayout('test-id-1');
      expect(loaded).not.toBeNull();
      expect(loaded?.name).toBe('Saved Layout');
    });

    it('saves layout with compression', async () => {
      const layout = createTestLayout({ name: 'Compressed Layout' });

      await saveLayout('compressed-id', layout);

      // Verify the layout round-trips correctly
      const loaded = await loadLayout('compressed-id');
      expect(loaded).toEqual(layout);
    });

    it('overwrites existing layout with same ID', async () => {
      const layout1 = createTestLayout({ name: 'Original' });
      const layout2 = createTestLayout({ name: 'Updated' });

      await saveLayout('overwrite-id', layout1);
      await saveLayout('overwrite-id', layout2);

      const loaded = await loadLayout('overwrite-id');
      expect(loaded?.name).toBe('Updated');
    });

    it('saves layout with bins', async () => {
      const layout = createTestLayout({
        name: 'Layout with Bins',
        bins: [
          {
            id: binId('bin-1'),
            x: gridUnits(0),
            y: gridUnits(0),
            width: gridUnits(2),
            depth: gridUnits(2),
            height: heightUnits(3),
            layerId: layerId('layer-1'),
            category: categoryId('default'),
            label: '',
            notes: '',
          },
          {
            id: binId('bin-2'),
            x: gridUnits(2),
            y: gridUnits(0),
            width: gridUnits(3),
            depth: gridUnits(2),
            height: heightUnits(3),
            layerId: layerId('layer-1'),
            category: categoryId('default'),
            label: '',
            notes: '',
          },
        ],
      });

      await saveLayout('bins-id', layout);

      const loaded = await loadLayout('bins-id');
      expect(loaded?.bins).toHaveLength(2);
      expect(loaded?.bins[0].id).toBe('bin-1');
      expect(loaded?.bins[1].id).toBe('bin-2');
    });

    it('saves layout with multiple layers', async () => {
      const layout = createTestLayout({
        layers: [
          { id: layerId('layer-1'), name: 'Bottom', height: heightUnits(3) },
          { id: layerId('layer-2'), name: 'Middle', height: heightUnits(3) },
          { id: layerId('layer-3'), name: 'Top', height: heightUnits(3) },
        ],
      });

      await saveLayout('layers-id', layout);

      const loaded = await loadLayout('layers-id');
      expect(loaded?.layers).toHaveLength(3);
      expect(loaded?.layers.map((l) => l.name)).toEqual(['Bottom', 'Middle', 'Top']);
    });

    it('saves layout with categories', async () => {
      const layout = createTestLayout({
        categories: [
          { id: categoryId('tools'), name: 'Tools', color: '#ff0000' },
          { id: categoryId('screws'), name: 'Screws', color: '#00ff00' },
          { id: categoryId('misc'), name: 'Miscellaneous', color: '#0000ff' },
        ],
      });

      await saveLayout('categories-id', layout);

      const loaded = await loadLayout('categories-id');
      expect(loaded?.categories).toHaveLength(3);
    });

    it('saves layout with fractional edges', async () => {
      const layout = createTestLayout({
        drawer: {
          width: gridUnits(10),
          depth: gridUnits(8),
          height: heightUnits(12),
          fractionalEdgeX: 'start',
          fractionalEdgeY: 'end',
        },
      });

      await saveLayout('fractional-id', layout);

      const loaded = await loadLayout('fractional-id');
      expect(loaded?.drawer.fractionalEdgeX).toBe('start');
      expect(loaded?.drawer.fractionalEdgeY).toBe('end');
    });
  });

  describe('loadLayout', () => {
    it('returns null for non-existent layout', async () => {
      const layout = await loadLayout('non-existent-id');

      expect(layout).toBeNull();
    });

    it('loads previously saved layout', async () => {
      const original = createTestLayout({ name: 'To Be Loaded' });
      await saveLayout('load-test-id', original);

      const loaded = await loadLayout('load-test-id');

      expect(loaded).toEqual(original);
    });

    it('preserves all layout properties on round-trip', async () => {
      const original: Layout = {
        version: '1.0',
        name: 'Full Layout',
        drawer: { width: gridUnits(15), depth: gridUnits(10), height: heightUnits(20) },
        layers: [
          { id: layerId('layer-1'), name: 'Layer 1', height: heightUnits(5) },
          { id: layerId('layer-2'), name: 'Layer 2', height: heightUnits(5) },
        ],
        bins: [
          {
            id: binId('bin-1'),
            x: gridUnits(0),
            y: gridUnits(0),
            width: gridUnits(3),
            depth: gridUnits(3),
            height: heightUnits(5),
            layerId: layerId('layer-1'),
            category: categoryId('tools'),
            label: 'Screwdrivers',
            notes: 'Various sizes',
          },
        ],
        categories: [
          { id: categoryId('tools'), name: 'Tools', color: '#e74c3c' },
          { id: categoryId('parts'), name: 'Parts', color: '#3498db' },
        ],
        gridUnitMm: mm(42),
        heightUnitMm: mm(7),
        printBedSize: mm(256),
      };

      await saveLayout('full-props-id', original);
      const loaded = await loadLayout('full-props-id');

      expect(loaded).toEqual(original);
    });
  });

  describe('deleteLayout', () => {
    it('removes layout from IndexedDB', async () => {
      const layout = createTestLayout();
      await saveLayout('delete-test-id', layout);

      // Verify it exists
      expect(await loadLayout('delete-test-id')).not.toBeNull();

      await deleteLayout('delete-test-id');

      // Verify it's gone
      expect(await loadLayout('delete-test-id')).toBeNull();
    });

    it('does not throw when deleting non-existent layout', async () => {
      await expect(deleteLayout('non-existent')).resolves.not.toThrow();
    });

    it('only removes specified layout', async () => {
      const layout1 = createTestLayout({ name: 'Layout 1' });
      const layout2 = createTestLayout({ name: 'Layout 2' });

      await saveLayout('keep-id', layout1);
      await saveLayout('delete-id', layout2);

      await deleteLayout('delete-id');

      expect(await loadLayout('keep-id')).not.toBeNull();
      expect(await loadLayout('delete-id')).toBeNull();
    });
  });

  describe('getAllLayoutIds', () => {
    it('returns empty array when no layouts exist', async () => {
      const ids = await getAllLayoutIds();

      expect(ids).toEqual([]);
    });

    it('returns all stored layout IDs', async () => {
      await saveLayout('id-1', createTestLayout({ name: 'Layout 1' }));
      await saveLayout('id-2', createTestLayout({ name: 'Layout 2' }));
      await saveLayout('id-3', createTestLayout({ name: 'Layout 3' }));

      const ids = await getAllLayoutIds();

      expect(ids).toHaveLength(3);
      expect(ids).toContain('id-1');
      expect(ids).toContain('id-2');
      expect(ids).toContain('id-3');
    });

    it('reflects deletions', async () => {
      await saveLayout('a', createTestLayout());
      await saveLayout('b', createTestLayout());
      await saveLayout('c', createTestLayout());

      await deleteLayout('b');

      const ids = await getAllLayoutIds();
      expect(ids).toHaveLength(2);
      expect(ids).toContain('a');
      expect(ids).toContain('c');
      expect(ids).not.toContain('b');
    });
  });

  describe('clearAllData', () => {
    it('removes all layouts from database', async () => {
      await saveLayout('clear-1', createTestLayout());
      await saveLayout('clear-2', createTestLayout());
      await saveLayout('clear-3', createTestLayout());

      await clearAllData();

      const ids = await getAllLayoutIds();
      expect(ids).toEqual([]);
    });

    it('allows saving after clearing', async () => {
      await saveLayout('before-clear', createTestLayout({ name: 'Before' }));
      await clearAllData();

      await saveLayout('after-clear', createTestLayout({ name: 'After' }));

      const loaded = await loadLayout('after-clear');
      expect(loaded?.name).toBe('After');
    });
  });

  describe('closeDatabase', () => {
    it('closes database connection', async () => {
      // Open database first
      await openLayoutDatabase();

      // Close should not throw
      closeDatabase();

      // Should be able to reopen
      const db = await openLayoutDatabase();
      expect(db).toBeDefined();
    });

    it('handles multiple close calls gracefully', () => {
      closeDatabase();
      closeDatabase();
      closeDatabase();
      // Should not throw
    });
  });

  describe('concurrent operations', () => {
    it('handles multiple saves sequentially', async () => {
      // Save multiple layouts (sequential to avoid fake-indexeddb race conditions)
      for (let i = 0; i < 5; i++) {
        const layout = createTestLayout({ name: `Layout ${i}` });
        await saveLayout(`seq-${i}`, layout);
      }

      // Verify all were saved
      const ids = await getAllLayoutIds();
      expect(ids).toHaveLength(5);

      // Verify data integrity
      for (let i = 0; i < 5; i++) {
        const loaded = await loadLayout(`seq-${i}`);
        expect(loaded?.name).toBe(`Layout ${i}`);
      }
    });

    it('handles multiple reads of same layout', async () => {
      const layout = createTestLayout({ name: 'Read Test' });
      await saveLayout('read-test', layout);

      // Multiple reads (sequential)
      const read1 = await loadLayout('read-test');
      const read2 = await loadLayout('read-test');
      const read3 = await loadLayout('read-test');

      expect(read1?.name).toBe('Read Test');
      expect(read2?.name).toBe('Read Test');
      expect(read3?.name).toBe('Read Test');
    });
  });

  describe('edge cases', () => {
    it('handles empty layout name', async () => {
      const layout = createTestLayout({ name: '' });

      await saveLayout('empty-name', layout);

      const loaded = await loadLayout('empty-name');
      expect(loaded?.name).toBe('');
    });

    it('handles layout with empty bins array', async () => {
      const layout = createTestLayout({ bins: [] });

      await saveLayout('empty-bins', layout);

      const loaded = await loadLayout('empty-bins');
      expect(loaded?.bins).toEqual([]);
    });

    it('handles layout with large number of bins', async () => {
      const bins = Array.from({ length: 100 }, (_, i): Bin => ({
        id: binId(`bin-${i}`),
        x: gridUnits(i % 10),
        y: gridUnits(Math.floor(i / 10)),
        width: gridUnits(1),
        depth: gridUnits(1),
        height: heightUnits(3),
        layerId: layerId('layer-1'),
        category: categoryId('default'),
        label: '',
        notes: '',
      }));

      const layout = createTestLayout({ bins });

      await saveLayout('many-bins', layout);

      const loaded = await loadLayout('many-bins');
      expect(loaded?.bins).toHaveLength(100);
    });

    it('handles special characters in layout ID', async () => {
      const layout = createTestLayout({ name: 'Special ID' });
      const specialId = 'layout-with-special_chars.123';

      await saveLayout(specialId, layout);

      const loaded = await loadLayout(specialId);
      expect(loaded?.name).toBe('Special ID');
    });

    it('handles unicode in layout name', async () => {
      const layout = createTestLayout({ name: '抽屉布局 Küchenschublade' });

      await saveLayout('unicode-name', layout);

      const loaded = await loadLayout('unicode-name');
      expect(loaded?.name).toBe('抽屉布局 Küchenschublade');
    });

    it('creates ml-data object store', async () => {
      const db = await openLayoutDatabase();
      expect(db.objectStoreNames.contains('ml-data')).toBe(true);
    });

    it('creates shared-with-me object store', async () => {
      const db = await openLayoutDatabase();
      expect(db.objectStoreNames.contains('shared-with-me')).toBe(true);
    });

    it('handles bin with optional properties', async () => {
      const layout = createTestLayout({
        bins: [
          {
            id: binId('full-bin'),
            x: gridUnits(0),
            y: gridUnits(0),
            width: gridUnits(2),
            depth: gridUnits(2),
            height: heightUnits(3),
            layerId: layerId('layer-1'),
            category: categoryId('default'),
            label: 'Test Label',
            notes: 'Some notes here',
            clearanceHeight: heightUnits(5),
            customProperties: {
              'custom-key': 'custom-value',
            },
          },
        ],
      });

      await saveLayout('full-bin-layout', layout);

      const loaded = await loadLayout('full-bin-layout');
      const bin = loaded?.bins[0];
      expect(bin?.label).toBe('Test Label');
      expect(bin?.notes).toBe('Some notes here');
      expect(bin?.clearanceHeight).toBe(5);
      expect(bin?.customProperties?.['custom-key']).toBe('custom-value');
    });
  });

  describe('when the list of layouts is lost again after a delete', () => {
    beforeEach(() => {
      localStorage.clear();
      resetAllStores();
    });

    afterEach(() => {
      localStorage.clear();
      resetAllStores();
    });

    it('keeps out a layout that another device deleted, and lists the others', async () => {
      const loseList = async (): Promise<void> => {
        const db = await openLayoutDatabase();
        await db.delete('library', 'index');
      };
      let library = createTestLibrary(layoutId('open'));
      for (const name of ['Desk', 'Shelf']) {
        library = expectOk(await createLayoutEntry(createTestLayout({ name }), library)).library;
      }
      library = { ...library, entries: library.entries.filter(({ id }) => id !== 'open') };
      const [desk, shelf] = library.entries;
      library = { ...library, activeLayoutId: shelf.id };
      await saveLibraryIndex(library);
      useLibraryStore.getState().setLibrary(library);
      useLayoutStore.getState().importLayout(createTestLayout({ name: 'Shelf' }), shelf.id, 'init');

      await loseList();
      await layoutAdapter.applyRemoteDelete(desk.id);
      expect((await loadLibraryIndex())?.entries.map(({ name }) => name)).toEqual(['Shelf']);
      await loseList();
      const started = expectOk(await initializeLayoutLibrary());

      expect(started.library.entries.map(({ name }) => name)).toEqual(['Shelf']);
    });
  });

  describe('ML data operations', () => {
    it('saves and loads ML data', async () => {
      const data = { labels: { abc123: ['1x1x3', '2x2x3'] } };
      await saveMlData('label-sizes', data);

      const loaded = await loadMlData<typeof data>('label-sizes');
      expect(loaded).toEqual(data);
    });

    it('returns null for non-existent ML data', async () => {
      const loaded = await loadMlData('non-existent');
      expect(loaded).toBeNull();
    });

    it('overwrites existing ML data', async () => {
      await saveMlData('key', { v: 1 });
      await saveMlData('key', { v: 2 });

      const loaded = await loadMlData<{ v: number }>('key');
      expect(loaded?.v).toBe(2);
    });
  });

  describe('shared-with-me operations', () => {
    const testEntries: SharedWithMeEntry[] = [
      {
        id: 'share-1',
        sourceShareId: 'shareAAA11111',
        name: 'Layout A',
        authorName: 'user1',
        permission: 'view',
        addedAt: Date.now() - 10000,
        lastAccessedAt: Date.now(),
        status: 'available',
      },
      {
        id: 'share-2',
        sourceShareId: 'shareBBB22222',
        name: 'Layout B',
        authorName: 'user2',
        permission: 'edit',
        addedAt: Date.now() - 5000,
        lastAccessedAt: Date.now(),
        status: 'available',
      },
    ];

    it('saves and loads entries', async () => {
      await saveSharedWithMeEntries(testEntries);

      const loaded = await loadSharedWithMeEntries();
      expect(loaded).toEqual(testEntries);
    });

    it('returns null when no entries exist', async () => {
      const loaded = await loadSharedWithMeEntries();
      expect(loaded).toBeNull();
    });

    it('overwrites existing entries', async () => {
      await saveSharedWithMeEntries(testEntries);
      const updated = [testEntries[0]];
      await saveSharedWithMeEntries(updated);

      const loaded = await loadSharedWithMeEntries();
      expect(loaded).toHaveLength(1);
    });

    it('clears entries', async () => {
      await saveSharedWithMeEntries(testEntries);
      await clearSharedWithMeEntries();

      const loaded = await loadSharedWithMeEntries();
      expect(loaded).toBeNull();
    });

    it('does not throw when clearing empty store', async () => {
      await expect(clearSharedWithMeEntries()).resolves.not.toThrow();
    });
  });
});
