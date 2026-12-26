/**
 * Unified storage backend abstraction.
 *
 * This module provides the primary interface for storage operations:
 * - Async operations: IndexedDB (primary, large capacity)
 * - Sync operations: localStorage only (for initialization)
 *
 * When IndexedDB is available, async saves go ONLY to IndexedDB to avoid
 * filling the ~5 MB localStorage quota.
 */

import * as localStorage from './backends/localStorage';
import * as indexedDB from './backends/indexedDB';
import type { Layout } from '@/core/types';
import type { Result, StorageError } from '@/core/result';
import { ok, isErr, isOk } from '@/core/result';

let cachedBackend: 'indexeddb' | null = null;

/**
 * Determine which storage backend to use for async operations.
 * Only a success is cached for the session: an open that fails once can succeed
 * on the next call, and the layouts are in IndexedDB.
 */
export async function getStorageBackend(): Promise<'indexeddb' | 'localstorage'> {
  if (cachedBackend) {
    return cachedBackend;
  }

  if (!(await indexedDB.isIndexedDBAvailable())) {
    return 'localstorage';
  }

  cachedBackend = 'indexeddb';
  return cachedBackend;
}

/**
 * Whether the database has opened on this page. Until then, each layout that
 * {@link loadAsync} returns is the copy in localStorage.
 */
export function hasIndexedDBOpened(): boolean {
  return cachedBackend === 'indexeddb';
}

/**
 * Reset the cached backend (for testing).
 */
export function resetStorageBackendCache(): void {
  cachedBackend = null;
}

// IndexedDB only — no localStorage backup (saves ~5 MB quota for other uses)

/**
 * Save a layout asynchronously.
 * When IndexedDB is available, tries IndexedDB first.
 * Falls back to localStorage when IndexedDB is unavailable or a write fails,
 * to avoid losing data.
 *
 * Returns Result<void, StorageError> so callers can handle storage
 * errors without catching exceptions.
 */
export async function saveAsync(key: string, layout: Layout): Promise<Result<void, StorageError>> {
  const backend = await getStorageBackend();

  if (backend === 'indexeddb') {
    try {
      await indexedDB.saveLayout(key, layout);
      return ok(undefined);
    } catch {
      // IndexedDB write failed — fall back to localStorage so data isn't lost
      const result = localStorage.saveLayout(key, layout);
      if (isErr(result)) {
        // Both backends failed — return the localStorage error since it
        // represents the final failure reason (e.g. quota exceeded)
        return result;
      }
      return ok(undefined);
    }
  } else {
    // Fallback: localStorage only
    return localStorage.saveLayout(key, layout);
  }
}

/**
 * Load a layout asynchronously with fallback.
 * Tries IndexedDB first, falls back to localStorage.
 */
export async function loadAsync(key: string): Promise<Layout | null> {
  const backend = await getStorageBackend();

  if (backend === 'indexeddb') {
    // Try IndexedDB first
    let layout = await indexedDB.loadLayout(key);

    // Fall back to localStorage if not in IndexedDB
    if (!layout) {
      const result = localStorage.loadLayout(key);
      layout = isOk(result) ? result.value : null;
    }

    return layout;
  } else {
    // localStorage only
    const result = localStorage.loadLayout(key);
    return isOk(result) ? result.value : null;
  }
}

/**
 * Delete a layout asynchronously from both backends.
 */
export async function deleteAsync(key: string): Promise<void> {
  const backend = await getStorageBackend();

  if (backend === 'indexeddb') {
    await indexedDB.deleteLayout(key);
  }

  // Always clean up localStorage
  localStorage.deleteFromLocalStorage(key);
}

// Use localStorage only - fast and synchronous

/**
 * Save a layout synchronously to localStorage.
 * Used during initialization when async is not available, and for the copy of a
 * save whose database did not open.
 * Returns Result with StorageError if storage is full.
 */
export function saveSync(key: string, layout: Layout): Result<void, StorageError> {
  return localStorage.saveLayout(key, layout);
}

/**
 * Load a layout synchronously from localStorage.
 * Used only during initialization.
 */
export function loadSync(key: string): Layout | null {
  const result = localStorage.loadLayout(key);
  return isOk(result) ? result.value : null;
}

/**
 * Delete a layout synchronously from localStorage.
 */
export function deleteSync(key: string): void {
  localStorage.deleteFromLocalStorage(key);
}
/**
 * Save arbitrary data synchronously to localStorage.
 * Returns Result with StorageError if storage is full.
 */
export function saveSyncGeneric(key: string, data: unknown): Result<void, StorageError> {
  return localStorage.saveToLocalStorage(key, data);
}

/**
 * Load arbitrary data synchronously from localStorage.
 */
// oxlint-disable-next-line @typescript-eslint/no-unnecessary-type-parameters -- T provides caller-side type safety
export function loadSyncGeneric<T>(key: string): T | null {
  const result = localStorage.loadFromLocalStorage<T>(key);
  return isOk(result) ? result.value : null;
}
export { getStorageUsagePercent } from './backends/localStorage';
export { getAllLayoutIds as getIndexedDBLayoutIds } from './backends/indexedDB';
export { isIndexedDBAvailable } from './backends/indexedDB';
