import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  loadSettings,
  normalizeSortOrder,
  normalizeCategories,
  normalizeViewMode,
  normalizeExportDestination,
} from '@/core/store/settings.normalize';
import { DEFAULT_BIN_LIST_SORT_ORDER } from '@/core/store/settings.types';
import type { BinSortField } from '@/core/store/settings.types';
import { categoryId } from '@/core/types';
import { SETTINGS_STORAGE_KEY } from '@/core/storage/storageKeys';
import { createIsolatedLocalStorageMock } from '@/test/testUtils';

describe('normalizeSortOrder', () => {
  it('returns defaults when stored is undefined', () => {
    expect(normalizeSortOrder(undefined)).toEqual(DEFAULT_BIN_LIST_SORT_ORDER);
  });

  it('returns defaults when stored is not an array', () => {
    expect(normalizeSortOrder('invalid' as never)).toEqual(DEFAULT_BIN_LIST_SORT_ORDER);
  });

  it('preserves valid stored sort order', () => {
    const stored = [{ field: 'label' as const, enabled: true }];
    const result = normalizeSortOrder(stored);
    expect(result[0]).toEqual({ field: 'label', enabled: true });
  });

  it('adds missing fields as disabled', () => {
    const stored: { field: BinSortField; enabled: boolean }[] = [{ field: 'label', enabled: true }];
    const result = normalizeSortOrder(stored);
    const storedFields = new Set(stored.map((s) => s.field));
    const addedFields = result.filter((s) => !storedFields.has(s.field));
    for (const added of addedFields) {
      expect(added.enabled).toBe(false);
    }
  });

  it('removes unknown fields', () => {
    const stored = [
      { field: 'label' as const, enabled: true },
      { field: 'unknown_field' as never, enabled: true },
    ];
    const result = normalizeSortOrder(stored);
    const fields = result.map((s) => s.field);
    expect(fields).not.toContain('unknown_field');
  });
});

describe('normalizeCategories', () => {
  it('returns null for null input', () => {
    expect(normalizeCategories(null)).toBeNull();
  });

  it('returns null for undefined input', () => {
    expect(normalizeCategories(undefined)).toBeNull();
  });

  it('returns null for empty array', () => {
    expect(normalizeCategories([])).toBeNull();
  });

  it('returns null for non-array', () => {
    expect(normalizeCategories('invalid' as never)).toBeNull();
  });

  it('returns valid categories', () => {
    const categories = [{ id: categoryId('cat-1'), name: 'Tools', color: '#ff0000' }];
    expect(normalizeCategories(categories)).toEqual(categories);
  });

  it('filters out categories with missing fields', () => {
    const categories = [
      { id: categoryId('cat-1'), name: 'Tools', color: '#ff0000' },
      { id: 'cat-2', name: 'Bad' } as never, // missing color
    ];
    const result = normalizeCategories(categories);
    expect(result).toHaveLength(1);
    expect(result?.[0].id).toBe('cat-1');
  });

  it('returns null if all categories are invalid', () => {
    const categories = [{ id: 123 } as never]; // invalid id type
    expect(normalizeCategories(categories)).toBeNull();
  });
});

describe('loadSettings', () => {
  let storage: ReturnType<typeof createIsolatedLocalStorageMock>;

  beforeEach(() => {
    storage = createIsolatedLocalStorageMock();
    vi.stubGlobal('localStorage', storage.mock);
  });

  afterEach(() => {
    storage.cleanup();
    vi.unstubAllGlobals();
  });

  it('drops the STL search sites that an older version saved, and keeps the other settings', () => {
    storage.mock.setItem(
      SETTINGS_STORAGE_KEY,
      JSON.stringify({
        theme: 'light',
        defaultDrawerWidth: 7,
        stlSearchSites: [
          {
            id: 'printables',
            name: 'Printables',
            urlTemplate: 'https://www.printables.com/search/models?q={query}',
            enabled: true,
            isDefault: true,
          },
        ],
      })
    );

    const settings = loadSettings();

    expect(settings).not.toHaveProperty('stlSearchSites');
    expect(settings.theme).toBe('light');
    expect(settings.defaultDrawerWidth).toBe(7);
  });
});

describe('normalizeViewMode', () => {
  it('returns grid for grid', () => {
    expect(normalizeViewMode('grid', 'list')).toBe('grid');
  });

  it('returns list for list', () => {
    expect(normalizeViewMode('list', 'grid')).toBe('list');
  });

  it('returns fallback for invalid value', () => {
    expect(normalizeViewMode('invalid', 'grid')).toBe('grid');
  });

  it('returns fallback for null', () => {
    expect(normalizeViewMode(null, 'list')).toBe('list');
  });

  it('returns fallback for undefined', () => {
    expect(normalizeViewMode(undefined, 'grid')).toBe('grid');
  });
});

describe('normalizeExportDestination', () => {
  it('defaults everything to off when nothing was stored', () => {
    expect(normalizeExportDestination({})).toEqual({
      exportUrlEnabled: false,
      exportUrl: '',
      exportUrlHeaderName: '',
      exportUrlHeaderValue: '',
      exportFolderName: null,
    });
  });

  it('keeps well-typed values', () => {
    const stored = {
      exportUrlEnabled: true,
      exportUrl: 'https://nas.local/upload',
      exportUrlHeaderName: 'X-API-Key',
      exportUrlHeaderValue: 'secret',
      exportFolderName: 'prints',
    };
    expect(normalizeExportDestination(stored)).toEqual(stored);
  });

  it('drops values of the wrong type', () => {
    expect(
      normalizeExportDestination({
        exportUrlEnabled: 'yes',
        exportUrl: 42,
        exportUrlHeaderName: null,
        exportUrlHeaderValue: {},
        exportFolderName: '',
      })
    ).toEqual(normalizeExportDestination({}));
  });
});
