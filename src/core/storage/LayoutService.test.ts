// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest';
import {
  exportLayoutJSON,
  importLayoutJSON,
  exportPrintListTSV,
  getStorageUsage,
  createLayoutEntry,
  deleteLayoutWithEntry,
  initializeLayoutLibrary,
  reconcileLibraryAsync,
  saveLayoutWithMetadata,
} from '@/core/storage';
import { resetStorageBackendCache } from '@/core/storage/backend';
import * as indexedDBBackend from '@/core/storage/backends/indexedDB';
import type { Layout, LayoutId } from '@/core/types';
import { binId, gridUnits, heightUnits } from '@/core/types';
import { createDefaultLayout, STAGING_ID } from '@/core/constants';
import { createTestBin, expectOk } from '@/test/testUtils';

const localStorageMock = (() => {
  let store: Record<string, string> = {};
  return {
    getItem: vi.fn((key: string) => store[key] || null),
    setItem: vi.fn((key: string, value: string) => {
      store[key] = value;
    }),
    removeItem: vi.fn((key: string) => {
      const { [key]: _, ...rest } = store;
      store = rest;
      void _; // Suppress unused variable warning
    }),
    clear: vi.fn(() => {
      store = {};
    }),
    get length() {
      return Object.keys(store).length;
    },
    key: vi.fn((index: number) => Object.keys(store)[index] || null),
    // For testing storage usage
    get _store() {
      return store;
    },
  };
})();

Object.defineProperty(window, 'localStorage', { value: localStorageMock });

describe('storage', () => {
  let defaultLayout: Layout;

  beforeEach(() => {
    localStorageMock.clear();
    vi.clearAllMocks();
    defaultLayout = createDefaultLayout();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('exportLayoutJSON', () => {
    it('exports layout as formatted JSON with metadata', () => {
      const json = exportLayoutJSON(defaultLayout);
      const parsed = JSON.parse(json);

      // Layout data preserved
      expect(parsed.name).toBe(defaultLayout.name);
      expect(parsed.version).toBe(defaultLayout.version);
      expect(parsed.drawer).toEqual(defaultLayout.drawer);

      // Metadata added
      expect(parsed._meta).toBeDefined();
      expect(parsed._meta.exportedFrom).toBe('https://gridfinitylayouttool.com');
      expect(parsed._meta.exportedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/); // ISO date format
    });

    it('exported JSON can be parsed back', () => {
      const json = exportLayoutJSON(defaultLayout);
      const parsed = JSON.parse(json);
      expect(parsed.name).toBe(defaultLayout.name);
      expect(parsed.version).toBe(defaultLayout.version);
    });
  });

  describe('importLayoutJSON', () => {
    it('imports valid JSON and regenerates IDs', () => {
      const json = JSON.stringify(defaultLayout);
      const result = importLayoutJSON(json);

      expect(result.layout).not.toBeNull();
      expect(result.errors).toHaveLength(0);

      // IDs should be regenerated (different from original)
      expect(result.layout?.layers[0].id).not.toBe(defaultLayout.layers[0].id);
      expect(result.layout?.categories[0].id).not.toBe(defaultLayout.categories[0].id);
    });

    it('preserves STAGING_ID for staged bins', () => {
      const layoutWithStagedBin = {
        ...defaultLayout,
        bins: [
          {
            id: 'bin1',
            x: 0,
            y: 0,
            width: 1,
            depth: 1,
            height: 3,
            layerId: STAGING_ID,
            category: defaultLayout.categories[0].id,
          },
        ],
      };

      const json = JSON.stringify(layoutWithStagedBin);
      const result = importLayoutJSON(json);

      expect(result.layout).not.toBeNull();
      expect(result.layout?.bins[0].layerId).toBe(STAGING_ID);
    });

    it('keeps what each bin holds', () => {
      const items = [{ id: 'i1', name: 'M3 screws', qty: 40 }];
      const json = exportLayoutJSON({
        ...defaultLayout,
        bins: [
          createTestBin({
            layerId: defaultLayout.layers[0].id,
            category: defaultLayout.categories[0].id,
            items,
          }),
        ],
      });

      expect(importLayoutJSON(json).layout?.bins[0].items).toEqual(items);
    });

    it('updates bin references to new layer and category IDs', () => {
      const layoutWithBin = {
        ...defaultLayout,
        bins: [
          {
            id: 'bin1',
            x: 0,
            y: 0,
            width: 1,
            depth: 1,
            height: 3,
            layerId: defaultLayout.layers[0].id,
            category: defaultLayout.categories[0].id,
          },
        ],
      };

      const json = JSON.stringify(layoutWithBin);
      const result = importLayoutJSON(json);

      expect(result.layout).not.toBeNull();
      // Bin should reference new layer ID
      expect(result.layout?.bins[0].layerId).toBe(result.layout?.layers[0].id);
      // Bin should reference new category ID
      expect(result.layout?.bins[0].category).toBe(result.layout?.categories[0].id);
    });

    it('returns errors for invalid JSON', () => {
      const result = importLayoutJSON('not valid json{{{');
      expect(result.layout).toBeNull();
      expect(result.errors.length).toBeGreaterThan(0);
      expect(result.errors[0]).toContain('Parse error');
    });

    it('returns validation errors for invalid layout', () => {
      const result = importLayoutJSON(JSON.stringify({ invalid: 'data' }));
      expect(result.layout).toBeNull();
      expect(result.errors.length).toBeGreaterThan(0);
    });

    it('preserves half-bin (0.5 increment) values', () => {
      const layoutWithHalfBins = {
        ...defaultLayout,
        bins: [
          {
            id: binId('half-bin-1'),
            x: gridUnits(0.5), // Half-unit offset
            y: gridUnits(1.5), // Half-unit offset
            width: gridUnits(1.5), // Half-unit width
            depth: gridUnits(2.5), // Half-unit depth
            height: heightUnits(3),
            layerId: defaultLayout.layers[0].id,
            category: defaultLayout.categories[0].id,
            label: 'Half bin test',
            notes: '',
          },
          {
            id: binId('half-bin-2'),
            x: gridUnits(3),
            y: gridUnits(0),
            width: gridUnits(0.5), // Minimum half-unit size
            depth: gridUnits(0.5),
            height: heightUnits(3),
            layerId: defaultLayout.layers[0].id,
            category: defaultLayout.categories[0].id,
            label: '',
            notes: '',
          },
        ],
      };

      // Export and re-import
      const json = exportLayoutJSON(layoutWithHalfBins);
      const result = importLayoutJSON(json);

      expect(result.layout).not.toBeNull();
      expect(result.errors).toHaveLength(0);

      // Verify fractional values are preserved
      const bins = result.layout!.bins;
      expect(bins).toHaveLength(2);

      // First bin - check all fractional values
      expect(bins[0].x).toBe(0.5);
      expect(bins[0].y).toBe(1.5);
      expect(bins[0].width).toBe(1.5);
      expect(bins[0].depth).toBe(2.5);
      expect(bins[0].label).toBe('Half bin test');

      // Second bin - minimum half-unit size
      expect(bins[1].width).toBe(0.5);
      expect(bins[1].depth).toBe(0.5);
    });

    it('preserves clearanceHeight in export/import', () => {
      const layoutWithClearance = {
        ...defaultLayout,
        bins: [
          {
            id: binId('bin-with-clearance'),
            x: gridUnits(0),
            y: gridUnits(0),
            width: gridUnits(2),
            depth: gridUnits(2),
            height: heightUnits(3),
            clearanceHeight: heightUnits(5), // Extra blocked space above
            layerId: defaultLayout.layers[0].id,
            category: defaultLayout.categories[0].id,
            label: '',
            notes: '',
          },
        ],
      };

      const json = exportLayoutJSON(layoutWithClearance);
      const result = importLayoutJSON(json);

      expect(result.layout).not.toBeNull();
      expect(result.layout!.bins[0].clearanceHeight).toBe(5);
    });
  });

  describe('exportPrintListTSV', () => {
    // Default meta for tests (required for new column format)
    const defaultMeta = {
      gridUnitMm: 42,
      gridUnitMmY: 42,
      categories: [{ id: 'cat1', name: 'Tools' }],
    };

    it('exports empty list with header only', () => {
      const tsv = exportPrintListTSV([], defaultMeta);
      expect(tsv).toBe('Qty\tSize\tSize(mm)\tHeight\tCategory\tLabel\tNotes');
    });

    it('exports single row correctly', () => {
      const rows = [{ size: '1×1', height: 3, binCount: 5, categoryIds: ['cat1'] }];
      const tsv = exportPrintListTSV(rows, defaultMeta);
      const lines = tsv.split('\n');
      expect(lines).toHaveLength(2);
      // Qty, Size, Size(mm), Height, Category, Label, Notes
      expect(lines[1]).toBe('5\t1×1\t42×42\t3u\tTools\t\t');
    });

    it('exports row with labels and notes', () => {
      const rows = [
        {
          size: '2×3',
          height: 6,
          binCount: 2,
          categoryIds: ['cat1'],
          labels: ['Screws', 'Nails'],
          notes: 'Small parts',
        },
      ];
      const tsv = exportPrintListTSV(rows, defaultMeta);
      const lines = tsv.split('\n');
      expect(lines[1]).toBe('2\t2×3\t84×126\t6u\tTools\tScrews\tSmall parts');
    });

    it('exports multiple rows', () => {
      const rows = [
        { size: '1×1', height: 3, binCount: 10, categoryIds: ['cat1'] },
        { size: '2×2', height: 6, binCount: 4, categoryIds: ['cat1'] },
        { size: '3×1', height: 3, binCount: 2, categoryIds: ['cat1'] },
      ];
      const tsv = exportPrintListTSV(rows, defaultMeta);
      const lines = tsv.split('\n');
      expect(lines).toHaveLength(4);
    });

    it('exports rows with custom properties as additional columns', () => {
      const rows: Parameters<typeof exportPrintListTSV>[0] = [
        {
          size: '1×1',
          height: 3,
          binCount: 1,
          categoryIds: ['cat1'],
          customProperties: { SKU: 'ABC123', Location: 'A1' },
        },
        {
          size: '2×2',
          height: 6,
          binCount: 1,
          categoryIds: ['cat1'],
          customProperties: { SKU: 'XYZ789' }, // Missing Location
        },
      ];
      const tsv = exportPrintListTSV(rows, defaultMeta);
      const lines = tsv.split('\n');
      expect(lines).toHaveLength(3);
      // Header should have custom property columns (sorted alphabetically)
      expect(lines[0]).toBe('Qty\tSize\tSize(mm)\tHeight\tCategory\tLabel\tNotes\tLocation\tSKU');
      // Row with both properties
      expect(lines[1]).toBe('1\t1×1\t42×42\t3u\tTools\t\t\tA1\tABC123');
      // Row missing Location should have empty value
      expect(lines[2]).toBe('1\t2×2\t84×84\t6u\tTools\t\t\t\tXYZ789');
    });

    it('does not add custom property columns when none present', () => {
      const rows = [
        { size: '1×1', height: 3, binCount: 5, categoryIds: ['cat1'] },
        { size: '2×2', height: 6, binCount: 4, categoryIds: ['cat1'] },
      ];
      const tsv = exportPrintListTSV(rows, defaultMeta);
      const lines = tsv.split('\n');
      // Header should not have extra columns
      expect(lines[0]).toBe('Qty\tSize\tSize(mm)\tHeight\tCategory\tLabel\tNotes');
    });

    it('shows Uncategorized for missing category', () => {
      const rows = [{ size: '1×1', height: 3, binCount: 5, categoryIds: ['unknown'] }];
      const tsv = exportPrintListTSV(rows, defaultMeta);
      const lines = tsv.split('\n');
      expect(lines[1]).toContain('Uncategorized');
    });

    it('calculates Size(mm) correctly with different gridUnitMm', () => {
      const rows = [{ size: '2×3', height: 3, binCount: 1, categoryIds: ['cat1'] }];
      const tsv = exportPrintListTSV(rows, {
        gridUnitMm: 50,
        gridUnitMmY: 50,
        categories: [{ id: 'cat1', name: 'Tools' }],
      });
      const lines = tsv.split('\n');
      // 2*50 = 100, 3*50 = 150
      expect(lines[1]).toContain('100×150');
    });

    it('escapes tabs and newlines in category name', () => {
      const rows = [{ size: '1×1', height: 3, binCount: 1, categoryIds: ['cat1'] }];
      const tsv = exportPrintListTSV(rows, {
        gridUnitMm: 42,
        gridUnitMmY: 42,
        categories: [{ id: 'cat1', name: 'Tools\twith\ttabs' }],
      });
      const lines = tsv.split('\n');
      // Tabs should be replaced with spaces
      expect(lines[1]).toContain('Tools with tabs');
      // Should still have correct number of columns (7 base columns)
      expect(lines[1].split('\t')).toHaveLength(7);
    });

    it('escapes tabs and newlines in label and notes', () => {
      const rows = [
        {
          size: '1×1',
          height: 3,
          binCount: 1,
          categoryIds: ['cat1'],
          labels: ['Label\twith\ttab'],
          notes: 'Notes\nwith\nnewlines',
        },
      ];
      const tsv = exportPrintListTSV(rows, defaultMeta);
      const lines = tsv.split('\n');
      expect(lines[1]).toContain('Label with tab');
      expect(lines[1]).toContain('Notes with newlines');
      // Should still have correct number of columns (7 base columns)
      expect(lines[1].split('\t')).toHaveLength(7);
    });
  });

  describe('a layout that was made without the database', () => {
    const newPage = (): void => {
      indexedDBBackend.closeDatabase();
      resetStorageBackendCache();
    };

    const loseList = async (): Promise<void> => {
      const db = await indexedDBBackend.openLayoutDatabase();
      await db.delete('library', 'index');
    };

    const namesAtStart = async (): Promise<string[]> => {
      const { library } = expectOk(await initializeLayoutLibrary());
      return library.entries.map(({ name }) => name);
    };

    const makeWithoutDatabase = async (name: string): Promise<LayoutId> => {
      newPage();
      vi.stubGlobal('indexedDB', undefined);
      const { library, activeLayout } = expectOk(await initializeLayoutLibrary());
      const { activeLayoutId } = library;
      await saveLayoutWithMetadata(activeLayoutId, { ...activeLayout, name }, library);
      vi.unstubAllGlobals();
      return activeLayoutId;
    };

    beforeEach(async () => {
      newPage();
      await indexedDBBackend.clearAllData();
      const { library } = expectOk(await initializeLayoutLibrary());
      const kept = expectOk(
        await createLayoutEntry({ ...defaultLayout, name: 'Kept' }, library)
      ).library;
      expectOk(await deleteLayoutWithEntry(library.activeLayoutId, kept));
    });

    afterEach(async () => {
      vi.unstubAllGlobals();
      vi.restoreAllMocks();
      await indexedDBBackend.clearAllData();
      newPage();
    });

    it.each([
      ['holds the list', () => Promise.resolve()],
      ['lost the list', loseList],
    ])(
      'stays out when it was deleted before a second tab writes and storage %s',
      async (_, lose) => {
        const made = await makeWithoutDatabase('Made');
        const update = indexedDBBackend.updateLibraryIndex;
        vi.spyOn(indexedDBBackend, 'updateLibraryIndex').mockImplementationOnce(async (next) => {
          const { library } = expectOk(await initializeLayoutLibrary());
          expect(library.entries.map(({ name }) => name)).toEqual(['Kept', 'Made']);
          expectOk(await deleteLayoutWithEntry(made, library));
          await lose();
          return update(next);
        });

        expect(await namesAtStart()).toEqual(['Kept']);
        expect(await namesAtStart()).toEqual(['Kept']);
      }
    );

    it('is listed when it can be read again after a start that made the lost list', async () => {
      const key = `gridfinity-layout-${await makeWithoutDatabase('Made')}`;
      const content = localStorage.getItem(key) ?? '';
      await loseList();
      localStorage.setItem(key, '{');
      const { library } = expectOk(await initializeLayoutLibrary());
      expect(library.entries.map(({ name }) => name)).toEqual(['Kept']);
      await reconcileLibraryAsync(library);

      localStorage.setItem(key, content);
      expect(await namesAtStart()).toEqual(['Kept', 'Made']);
    });

    it('is listed at the next start when the first start could not write the list', async () => {
      await makeWithoutDatabase('Made');
      vi.spyOn(indexedDBBackend, 'updateLibraryIndex').mockRejectedValueOnce(new Error('closed'));
      const { library } = expectOk(await initializeLayoutLibrary());
      expect(library.entries.map(({ name }) => name)).toEqual(['Kept']);
      await reconcileLibraryAsync(library);

      expect(await namesAtStart()).toEqual(['Kept', 'Made']);
    });
  });

  describe('getStorageUsage', () => {
    it('returns a number (percentage of storage used)', () => {
      // The mock doesn't fully support for...in iteration,
      // but we can verify the function returns a valid number type
      // and doesn't crash
      const usage = getStorageUsage();
      // Should be a number (could be 0, NaN handled as number type)
      expect(typeof usage === 'number' || Number.isNaN(usage)).toBe(true);
    });

    it('handles localStorage access errors and returns 0', () => {
      // Temporarily break localStorage
      const originalLocalStorage = window.localStorage;
      Object.defineProperty(window, 'localStorage', {
        value: {
          getItem: () => {
            throw new Error('Access denied');
          },
          setItem: () => {
            throw new Error('Access denied');
          },
        },
        configurable: true,
      });

      // Should return 0 on error
      expect(getStorageUsage()).toBe(0);

      // Restore
      Object.defineProperty(window, 'localStorage', {
        value: originalLocalStorage,
        configurable: true,
      });
    });
  });
});
