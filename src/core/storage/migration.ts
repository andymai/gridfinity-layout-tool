/**
 * Migration utilities for moving layout data from localStorage to IndexedDB.
 *
 * This module handles the one-time migration of existing layout data to the
 * new IndexedDB storage system, which provides much larger capacity (50MB+
 * vs 5MB) and better performance for large datasets.
 *
 * Migration strategy:
 * - Individual layouts are moved to IndexedDB
 * - Migration is idempotent (safe to run multiple times)
 * - A flag tracks completion to avoid re-running
 */

import * as backend from './backend';
import * as localStorage from './backends/localStorage';
import * as indexedDB from './backends/indexedDB';
import type { Layout } from '@/core/types';
import { LAYOUT_KEY_PREFIX, MIGRATION_FLAG_KEY } from './storageKeys';
import { getLayoutStorageKey } from './LayoutService';

// Result types
interface MigrationResult {
  success: boolean;
  error?: string;
}

interface BulkMigrationResult {
  success: boolean;
  migratedCount: number;
  skippedCount: number;
  errors: string[];
}

function getLocalStorageLayoutIds(): string[] {
  return localStorage.getAllLayoutIds(LAYOUT_KEY_PREFIX);
}

/**
 * Load a layout from localStorage by ID.
 */
function loadLayoutFromLocalStorage(layoutId: string): Layout | null {
  const key = getLayoutStorageKey(layoutId);
  const result = localStorage.loadLayout(key);
  return result.ok ? result.value : null;
}

/**
 * Check if migration from localStorage to IndexedDB is needed.
 */
export async function isMigrationNeeded(): Promise<boolean> {
  // Check if migration has already been completed
  if (window.localStorage.getItem(MIGRATION_FLAG_KEY) === 'true') {
    return false;
  }

  // Check if IndexedDB is available
  if (!(await backend.isIndexedDBAvailable())) {
    return false;
  }

  // Check if there are layouts in localStorage that need migration
  const localStorageIds = getLocalStorageLayoutIds();
  return localStorageIds.length > 0;
}

/**
 * Migrate a single layout from localStorage to IndexedDB.
 */
export async function migrateLayoutToIndexedDB(layoutId: string): Promise<MigrationResult> {
  try {
    const layout = loadLayoutFromLocalStorage(layoutId);

    if (!layout) {
      return {
        success: false,
        error: `Layout ${layoutId} not found in localStorage or failed to parse`,
      };
    }

    await indexedDB.saveLayout(layoutId, layout);

    return { success: true };
  } catch (error) {
    return {
      success: false,
      error: `Failed to migrate layout ${layoutId}: ${(error as Error).message}`,
    };
  }
}

/**
 * Migrate all layouts from localStorage to IndexedDB.
 * This is the main migration function to call during app initialization.
 */
export async function migrateAllLayoutsToIndexedDB(): Promise<BulkMigrationResult> {
  const result: BulkMigrationResult = {
    success: true,
    migratedCount: 0,
    skippedCount: 0,
    errors: [],
  };

  // Check if IndexedDB is available
  if (!(await backend.isIndexedDBAvailable())) {
    return {
      ...result,
      success: false,
      errors: ['IndexedDB is not available'],
    };
  }

  const localStorageIds = getLocalStorageLayoutIds();

  if (localStorageIds.length === 0) {
    // Nothing to migrate, but set flag to skip future checks
    window.localStorage.setItem(MIGRATION_FLAG_KEY, 'true');
    return result;
  }

  // Get existing IndexedDB layout IDs to avoid overwriting
  const indexedDBIds = new Set(await backend.getIndexedDBLayoutIds());

  // Migrate each layout
  for (const layoutId of localStorageIds) {
    // Skip if already in IndexedDB
    if (indexedDBIds.has(layoutId)) {
      result.skippedCount++;
      continue;
    }

    const migrationResult = await migrateLayoutToIndexedDB(layoutId);

    if (migrationResult.success) {
      result.migratedCount++;
    } else {
      result.errors.push(migrationResult.error || `Unknown error for ${layoutId}`);
    }
  }

  // Mark as failed if any individual layout migration errored
  if (result.errors.length > 0) {
    result.success = false;
  }

  // Only set migration flag if all layouts migrated successfully
  if (result.errors.length === 0) {
    window.localStorage.setItem(MIGRATION_FLAG_KEY, 'true');
  }

  return result;
}

/**
 * Clear the migration flag (for testing or re-migration).
 */
export function clearMigrationFlag(): void {
  window.localStorage.removeItem(MIGRATION_FLAG_KEY);
}
