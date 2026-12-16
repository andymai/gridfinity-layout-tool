// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { expectOk, expectErr, createTestLayout } from '@/test/testUtils';
import { ok } from '@/core/result';

// Mock all dependencies before importing the module under test
vi.mock('@/core/storage/backend', () => ({
  isIndexedDBAvailable: vi.fn(),
  getIndexedDBLayoutIds: vi.fn(),
}));

vi.mock('@/core/storage/backends/localStorage', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...(actual as Record<string, unknown>),
    getAllLayoutIds: vi.fn(),
    loadLayout: vi.fn(),
  };
});

vi.mock('@/core/storage/backends/indexedDB', () => ({
  saveLayout: vi.fn(),
}));

// Import mocked modules
import * as backend from '@/core/storage/backend';
import * as localStorageBackend from '@/core/storage/backends/localStorage';
import * as indexedDBBackend from '@/core/storage/backends/indexedDB';

// Import the module under test
import {
  isMigrationNeeded,
  migrateLayoutToIndexedDB,
  migrateAllLayoutsToIndexedDB,
  clearMigrationFlag,
} from '@/core/storage/migration';

describe('migration.ts', () => {
  const MIGRATION_FLAG_KEY = 'gridfinity-indexeddb-migrated';

  beforeEach(() => {
    vi.clearAllMocks();
    // Clear migration flag
    localStorage.removeItem(MIGRATION_FLAG_KEY);
  });

  afterEach(() => {
    localStorage.removeItem(MIGRATION_FLAG_KEY);
  });

  describe('isMigrationNeeded', () => {
    it('returns false if migration flag is already set', async () => {
      localStorage.setItem(MIGRATION_FLAG_KEY, 'true');

      const result = await isMigrationNeeded();

      expect(result).toBe(false);
      expect(backend.isIndexedDBAvailable).not.toHaveBeenCalled();
    });

    it('returns false if IndexedDB is not available', async () => {
      vi.mocked(backend.isIndexedDBAvailable).mockResolvedValue(false);

      const result = await isMigrationNeeded();

      expect(result).toBe(false);
    });

    it('returns false if no layouts exist in localStorage', async () => {
      vi.mocked(backend.isIndexedDBAvailable).mockResolvedValue(true);
      vi.mocked(localStorageBackend.getAllLayoutIds).mockReturnValue([]);

      const result = await isMigrationNeeded();

      expect(result).toBe(false);
    });

    it('returns true if IndexedDB available and layouts exist in localStorage', async () => {
      vi.mocked(backend.isIndexedDBAvailable).mockResolvedValue(true);
      vi.mocked(localStorageBackend.getAllLayoutIds).mockReturnValue(['layout-1', 'layout-2']);

      const result = await isMigrationNeeded();

      expect(result).toBe(true);
    });
  });

  describe('migrateLayoutToIndexedDB', () => {
    it('returns error if layout not found in localStorage', async () => {
      vi.mocked(localStorageBackend.loadLayout).mockReturnValue(ok(null));

      const result = await migrateLayoutToIndexedDB('missing-layout');

      expect(result.success).toBe(false);
      expect(result.error).toContain('not found in localStorage');
    });

    it('successfully migrates layout to IndexedDB', async () => {
      const testLayout = createTestLayout();
      vi.mocked(localStorageBackend.loadLayout).mockReturnValue(ok(testLayout));
      vi.mocked(indexedDBBackend.saveLayout).mockResolvedValue(undefined);

      const result = await migrateLayoutToIndexedDB('layout-123');

      expect(result.success).toBe(true);
      expect(indexedDBBackend.saveLayout).toHaveBeenCalledWith('layout-123', testLayout);
    });

    it('returns error if IndexedDB save fails', async () => {
      const testLayout = createTestLayout();
      vi.mocked(localStorageBackend.loadLayout).mockReturnValue(ok(testLayout));
      vi.mocked(indexedDBBackend.saveLayout).mockRejectedValue(new Error('IndexedDB write failed'));

      const result = await migrateLayoutToIndexedDB('layout-123');

      expect(result.success).toBe(false);
      expect(result.error).toContain('Failed to migrate');
      expect(result.error).toContain('IndexedDB write failed');
    });
  });

  describe('migrateAllLayoutsToIndexedDB', () => {
    it('returns error if IndexedDB is not available', async () => {
      vi.mocked(backend.isIndexedDBAvailable).mockResolvedValue(false);

      const result = await migrateAllLayoutsToIndexedDB();

      expect(result.success).toBe(false);
      expect(result.errors).toContain('IndexedDB is not available');
    });

    it('sets migration flag and returns success for empty localStorage', async () => {
      vi.mocked(backend.isIndexedDBAvailable).mockResolvedValue(true);
      vi.mocked(localStorageBackend.getAllLayoutIds).mockReturnValue([]);

      const result = await migrateAllLayoutsToIndexedDB();

      expect(result.success).toBe(true);
      expect(result.migratedCount).toBe(0);
      expect(result.skippedCount).toBe(0);
      expect(localStorage.getItem(MIGRATION_FLAG_KEY)).toBe('true');
    });

    it('skips layouts that already exist in IndexedDB', async () => {
      vi.mocked(backend.isIndexedDBAvailable).mockResolvedValue(true);
      vi.mocked(localStorageBackend.getAllLayoutIds).mockReturnValue(['layout-1', 'layout-2']);
      vi.mocked(backend.getIndexedDBLayoutIds).mockResolvedValue(['layout-1']);
      vi.mocked(localStorageBackend.loadLayout).mockReturnValue(ok(createTestLayout()));
      vi.mocked(indexedDBBackend.saveLayout).mockResolvedValue(undefined);

      const result = await migrateAllLayoutsToIndexedDB();

      expect(result.success).toBe(true);
      expect(result.skippedCount).toBe(1);
      expect(result.migratedCount).toBe(1);
    });

    it('migrates all layouts and sets flag', async () => {
      vi.mocked(backend.isIndexedDBAvailable).mockResolvedValue(true);
      vi.mocked(localStorageBackend.getAllLayoutIds).mockReturnValue([
        'layout-1',
        'layout-2',
        'layout-3',
      ]);
      vi.mocked(backend.getIndexedDBLayoutIds).mockResolvedValue([]);
      vi.mocked(localStorageBackend.loadLayout).mockReturnValue(ok(createTestLayout()));
      vi.mocked(indexedDBBackend.saveLayout).mockResolvedValue(undefined);

      const result = await migrateAllLayoutsToIndexedDB();

      expect(result.success).toBe(true);
      expect(result.migratedCount).toBe(3);
      expect(result.skippedCount).toBe(0);
      expect(result.errors).toHaveLength(0);
      expect(localStorage.getItem(MIGRATION_FLAG_KEY)).toBe('true');
    });

    it('collects errors but continues migration', async () => {
      vi.mocked(backend.isIndexedDBAvailable).mockResolvedValue(true);
      vi.mocked(localStorageBackend.getAllLayoutIds).mockReturnValue(['layout-1', 'layout-2']);
      vi.mocked(backend.getIndexedDBLayoutIds).mockResolvedValue([]);
      vi.mocked(localStorageBackend.loadLayout)
        .mockReturnValueOnce(ok(null)) // layout-1 fails (not found)
        .mockReturnValueOnce(ok(createTestLayout())); // layout-2 succeeds
      vi.mocked(indexedDBBackend.saveLayout).mockResolvedValue(undefined);

      const result = await migrateAllLayoutsToIndexedDB();

      expect(result.migratedCount).toBe(1);
      expect(result.errors).toHaveLength(1);
      expect(result.errors[0]).toContain('layout-1');
    });

    it('sets success to false when any layout fails to migrate', async () => {
      vi.mocked(backend.isIndexedDBAvailable).mockResolvedValue(true);
      vi.mocked(localStorageBackend.getAllLayoutIds).mockReturnValue(['layout-1', 'layout-2']);
      vi.mocked(backend.getIndexedDBLayoutIds).mockResolvedValue([]);
      vi.mocked(localStorageBackend.loadLayout)
        .mockReturnValueOnce(ok(null)) // layout-1 fails (not found)
        .mockReturnValueOnce(ok(createTestLayout())); // layout-2 succeeds
      vi.mocked(indexedDBBackend.saveLayout).mockResolvedValue(undefined);

      const result = await migrateAllLayoutsToIndexedDB();

      expect(result.success).toBe(false);
      expect(result.errors).toHaveLength(1);
    });
  });

  describe('clearMigrationFlag', () => {
    it('removes the migration flag from localStorage', () => {
      localStorage.setItem(MIGRATION_FLAG_KEY, 'true');

      clearMigrationFlag();

      expect(localStorage.getItem(MIGRATION_FLAG_KEY)).toBeNull();
    });
  });
});
