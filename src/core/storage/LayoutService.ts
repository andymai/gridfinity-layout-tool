/**
 * Layout Service - all layout and library CRUD operations.
 *
 * This module provides the primary interface for managing layouts:
 * - Async operations (saveLayoutAsync, loadLayoutAsync): Runtime use
 * - Sync operations (saveLayoutSync, loadLayoutSync): Initialization only
 * - Library management (saveLibrary, loadLibrary, initializeLayoutLibrary)
 * - Result-based operations (*Result suffix): Type-safe error handling
 *
 * Naming convention:
 * - *Async suffix: Uses IndexedDB (primary), returns Promise
 * - *Sync suffix: Uses localStorage only, synchronous
 * - *Result suffix: Returns Result<T, StorageError> for explicit error handling
 */

import * as backend from './backend';
import * as indexedDB from './backends/indexedDB';
import type { NextIndex, UnlistedLayout } from '@/core/storage/backends/indexedDB';
import { salvageImport } from '@/shared/utils/validation';
import {
  CONSTRAINTS,
  DEFAULT_LAYOUT_NAME,
  generateCategoryId,
  generateLayerId,
  getDefaultDrawerSize,
} from '@/core/constants';
import { generateLayoutId } from '@/shared/utils';
import { isDatabaseMissing } from '@/shared/utils/missingDatabase';
import { computePreview } from './preview';
import { createStartingLayout } from './startingLayout';
import { noteUnmadeDelete } from '@/core/storage/unmadeDeletes';
import type { Layout, LayoutId, LayoutLibrary, LayoutEntry } from '@/core/types';
import { mm, gridUnits, heightUnits, layoutId as toLayoutId } from '@/core/types';
import type { Result, StorageError } from '@/core/result';
import {
  ok,
  err,
  isErr,
  isOk,
  tryCatchAsync,
  storageNotFound,
  storageCorrupted,
  storageUnavailable,
} from '@/core/result';
import { notifyLibraryChanged } from './librarySync';
import { findLibraryEntry, isUsableIndex } from '@/core/storage/libraryUtils';
import { OLDER_THAN_ANY_ACCOUNT_COPY } from '@/shared/utils/editStamp';
import {
  LAYOUT_KEY_PREFIX,
  LEGACY_STORAGE_KEY,
  LIBRARY_STORAGE_KEY,
  MADE_WITHOUT_DATABASE_KEY,
} from '@/core/storage/storageKeys';
import { saveToLocalStorage } from '@/core/storage/backends/localStorage';

/**
 * Get the storage key for a specific layout by ID.
 */
export function getLayoutStorageKey(layoutId: string): string {
  return `${LAYOUT_KEY_PREFIX}${layoutId}`;
}

/**
 * Get storage usage percentage (0-100).
 */
export function getStorageUsage(): number {
  return backend.getStorageUsagePercent();
}
/**
 * Result of parsing storage data into a Layout.
 */
type ParseResult = { success: true; layout: Layout } | { success: false; errors: string[] };

/**
 * Parse and validate raw storage data into a typed Layout.
 * Migrates the schema and uses lenient validation (salvageImport) so that
 * bins with placement issues (collisions, out-of-bounds) are moved to staging
 * instead of rejecting the entire layout.
 */
function parseLayoutData(data: unknown): ParseResult {
  if (!data || typeof data !== 'object') {
    return { success: false, errors: ['No data or invalid type'] };
  }

  const result = salvageImport(data);

  if (!result.valid) {
    return { success: false, errors: ['Layout structure is invalid'] };
  }

  if (result.salvaged.length > 0) {
    console.warn(
      `[LayoutService] Layout loaded with ${result.salvaged.length} correction(s):`,
      result.salvaged
    );
  }

  return { success: true, layout: result.layout };
}

function validateLoadedData(layoutId: string, data: unknown, silent = false): Layout | null {
  if (!data) return null;

  const result = parseLayoutData(data);
  if (!result.success) {
    if (!silent) {
      console.warn(`Layout ${layoutId} failed validation:`, result.errors);
    }
    return null;
  }

  return result.layout;
}
/**
 * Save a layout asynchronously to IndexedDB.
 * Falls back to localStorage when IndexedDB is unavailable.
 * Returns Result indicating success or storage failure.
 */
export async function saveLayoutAsync(
  layoutId: string,
  layout: Layout
): Promise<Result<void, StorageError>> {
  const key = getLayoutStorageKey(layoutId);
  return backend.saveAsync(key, layout);
}

/**
 * Load a layout asynchronously.
 * Tries IndexedDB first, falls back to localStorage.
 */
export async function loadLayoutAsync(layoutId: string): Promise<Layout | null> {
  const key = getLayoutStorageKey(layoutId);
  const data = await backend.loadAsync(key);
  return validateLoadedData(layoutId, data);
}

// These functions return Result<T, StorageError> for explicit error handling.
// Use these when you need detailed error information for user feedback.

/**
 * Load a layout asynchronously with Result-based error handling.
 * Returns Ok with the layout, or Err with specific StorageError.
 *
 * Unlike loadLayoutAsync which returns null for both "not found" and "corrupted",
 * this function distinguishes between these cases for better error handling.
 *
 * @example
 * ```ts
 * const result = await loadLayoutResult(id);
 * match(result, {
 *   ok: (layout) => setLayout(layout),
 *   err: (error) => {
 *     if (error.code === 'STORAGE_NOT_FOUND') {
 *       // Handle missing layout
 *     } else if (error.code === 'STORAGE_CORRUPTED') {
 *       // Offer recovery options
 *     }
 *   }
 * });
 * ```
 */
export async function loadLayoutResult(layoutId: string): Promise<Result<Layout, StorageError>> {
  const key = getLayoutStorageKey(layoutId);

  let data: Layout | null;
  try {
    data = await backend.loadAsync(key);
  } catch (error) {
    return err(storageUnavailable('indexedDB', error));
  }

  if (!data) {
    return err(storageNotFound(key));
  }

  const result = parseLayoutData(data);
  if (!result.success) {
    return err(storageCorrupted(key, result.errors));
  }

  return ok(result.layout);
}

/**
 * Save a layout synchronously to localStorage.
 * Use only during initialization when async is not available.
 * Returns Result with StorageError if storage is full.
 */
export function saveLayoutSync(layoutId: string, layout: Layout): Result<void, StorageError> {
  const key = getLayoutStorageKey(layoutId);
  return backend.saveSync(key, layout);
}

/**
 * Load a layout synchronously from localStorage.
 * Use only during initialization.
 *
 * Note: backend.loadSync already handles JSON parse errors internally,
 * and validateLoadedData returns null for invalid data, so no try-catch
 * is needed here.
 */
export function loadLayoutSync(layoutId: string): Layout | null {
  const key = getLayoutStorageKey(layoutId);
  const data = backend.loadSync(key);
  return validateLoadedData(layoutId, data);
}

/**
 * Delete a layout synchronously from localStorage.
 */
export function deleteLayoutSync(layoutId: string): void {
  const key = getLayoutStorageKey(layoutId);
  backend.deleteSync(key);
}
/**
 * Save the layout library index to IndexedDB.
 * Returns a Result indicating success or storage failure.
 *
 * Callers that don't need to check the result can fire-and-forget
 * (the Promise resolves silently on success).
 */
export async function saveLibrary(library: LayoutLibrary): Promise<Result<void, StorageError>> {
  const result = await tryCatchAsync(
    async () => {
      await indexedDB.saveLibraryIndex(library);
      notifyLibraryChanged();
    },
    (error): StorageError => storageUnavailable('indexedDB', error)
  );

  return result;
}

/**
 * Validate the structural integrity of a parsed library object.
 * Does NOT check whether individual layouts exist in storage — that
 * is deferred to reconcileLibraryAsync() after mount.
 *
 * Returns null if the library is structurally invalid or has no entries.
 */
function validateLibraryStructure(parsed: LayoutLibrary): LayoutLibrary | null {
  if (!isUsableIndex(parsed)) {
    console.warn('Invalid library format');
    return null;
  }

  // Ensure activeLayoutId references a valid entry
  if (!parsed.entries.some((e: LayoutEntry) => e.id === parsed.activeLayoutId)) {
    return { ...parsed, activeLayoutId: parsed.entries[0].id };
  }

  return parsed;
}

/**
 * Reconcile library entries against actual layout data in storage.
 * Removes orphaned entries whose layout data {@link loadLayoutAsync} cannot find.
 * Call this after mount to clean up without blocking startup.
 */
export async function reconcileLibraryAsync(library: LayoutLibrary): Promise<LayoutLibrary | null> {
  await indexedDB.noteUnlistedLayouts().catch(() => undefined);
  const storedIds = new Set(await indexedDB.getAllLayoutIds());

  const orphans = new Set<string>();
  for (const { id } of library.entries) {
    const key = getLayoutStorageKey(id);
    if (storedIds.has(key) || backend.loadSync(key) !== null) continue;
    console.warn(`Layout ${id} listed in library but not found in storage, removing`);
    orphans.add(id);
  }

  if (orphans.size === 0) {
    return null; // No changes needed
  }

  const isKept = (entry: LayoutEntry): boolean => !orphans.has(entry.id);
  if (!library.entries.some(isKept)) {
    console.warn('All library entries are orphaned — will not clear library');
    return null;
  }

  const withoutOrphans = (index: LayoutLibrary): LayoutLibrary => {
    const entries = index.entries.filter(isKept);
    return {
      ...index,
      entries,
      activeLayoutId: entries.some((e) => e.id === library.activeLayoutId)
        ? library.activeLayoutId
        : entries[0].id,
    };
  };
  const cleaned = withoutOrphans(library);

  // Best-effort. The stored index keeps its other entries and their times, which
  // `library` does not have after a start whose database was closed.
  const noteOrphans = (entries: readonly LayoutEntry[]): void => {
    for (const entry of entries) {
      if (orphans.has(entry.id)) noteUnmadeDelete(entry.id, entry.modifiedAt);
    }
  };
  noteOrphans(library.entries);
  const written = await updateStoredLibrary((stored, unlisted) => {
    noteOrphans(stored?.entries ?? []);
    if (stored?.entries.some(isKept)) return withoutOrphans(stored);
    return withUnlisted(cleaned, unlisted);
  });
  if (isErr(written)) return cleaned;

  // The page takes those entries too: a delete writes the page's list as the index.
  return withEntryOf(cleaned, withActiveLayoutOf(cleaned, written.value));
}

/**
 * Load the layout library index from IndexedDB.
 */
export async function loadLibraryAsync(): Promise<LayoutLibrary | null> {
  try {
    const parsed = await indexedDB.loadLibraryIndex();
    if (!parsed) return null;
    return validateLibraryStructure(parsed);
  } catch {
    // IndexedDB unavailable or read failed — caller falls back to localStorage
    return null;
  }
}

/**
 * Load the layout library index from localStorage (sync fallback).
 * Distinguishes between "not found" and "corrupted" for correct initialization behavior.
 */
export function loadLibrary(): LayoutLibrary | null {
  try {
    const parsed = backend.loadSyncGeneric<LayoutLibrary>(LIBRARY_STORAGE_KEY);
    if (!parsed) return null;
    return validateLibraryStructure(parsed);
  } catch {
    return null;
  }
}

function entriesOf(unlisted: readonly UnlistedLayout[] = []): LayoutEntry[] {
  return unlisted.flatMap(({ id, content }) => {
    const layout = validateLoadedData(id, content);
    if (!layout) return [];
    const entry = createLibraryEntry(toLayoutId(id), layout);
    return [{ ...entry, modifiedAt: OLDER_THAN_ANY_ACCOUNT_COPY }];
  });
}

export function withUnlisted(
  library: LayoutLibrary,
  unlisted?: readonly UnlistedLayout[]
): LayoutLibrary {
  const found = entriesOf(unlisted?.filter(({ id }) => !findLibraryEntry(library, id)));
  return found.length === 0 ? library : { ...library, entries: [...library.entries, ...found] };
}

function libraryOf(unlisted?: readonly UnlistedLayout[]): LayoutLibrary | null {
  const entries = entriesOf(unlisted);
  if (entries.length === 0) return null;
  const [{ id }] = entries;
  return { version: '1.0', activeLayoutId: id, settings: {}, entries, listId: generateLayoutId() };
}

/**
 * Writes the index that `nextIndex` makes of the stored one, and resolves to it.
 * Each index write of a start, and of the cleanup after it, goes through here.
 * To a start, an index that it could not read looks the same as no index, and
 * `saveLibrary` would then replace the entries of every saved layout.
 *
 * The connection can be lost after the commit. `nextIndex` then runs again and
 * gets a copy of its own index, so tell that index by its content, not by identity.
 */
async function updateStoredLibrary<Next extends LayoutLibrary | null>(
  nextIndex: NextIndex<Next>
): Promise<Result<Next, StorageError>> {
  const written = await tryCatchAsync(
    () =>
      indexedDB.updateLibraryIndex((stored, unlisted, removed) =>
        nextIndex(stored && validateLibraryStructure(stored), unlisted, removed)
      ),
    (error): StorageError => storageUnavailable('indexedDB', error)
  );
  if (isOk(written) && written.value) notifyLibraryChanged();
  return written;
}

/**
 * The stored index with the active layout of `library` as the active one. The
 * other parts of `library` do not count, because they can come from an old index
 * in localStorage that still lists deleted layouts.
 */
function withActiveLayoutOf(library: LayoutLibrary, stored: LayoutLibrary | null): LayoutLibrary {
  if (!stored) return library;
  const { activeLayoutId } = library;
  const isActive = (entry: LayoutEntry): boolean => entry.id === activeLayoutId;
  return {
    ...stored,
    activeLayoutId,
    entries: stored.entries.some(isActive)
      ? stored.entries
      : [...stored.entries, ...library.entries.filter(isActive)],
  };
}

/**
 * `index` with the active entry of `opened`, which describes the copy that this
 * page has read. With the time of a later save of another tab, the next save here
 * would pass the check for a newer copy and undo that save.
 */
function withEntryOf(opened: LayoutLibrary, index: LayoutLibrary): LayoutLibrary {
  const own = opened.entries.find((entry) => entry.id === opened.activeLayoutId);
  if (!own) return index;
  return { ...index, entries: index.entries.map((entry) => (entry.id === own.id ? own : entry)) };
}

async function migrateLocalLibrary(
  local: LayoutLibrary
): Promise<LayoutLibrary | 'all-removed' | 'closed'> {
  const renamed: LayoutLibrary = { ...local, listId: generateLayoutId() };
  let moved = renamed;
  const written = await updateStoredLibrary((stored, unlisted, removed) => {
    if (stored) return stored;
    const entries = renamed.entries.filter(({ id }) => !removed?.has(id));
    const next = validateLibraryStructure(withUnlisted({ ...renamed, entries }, unlisted));
    if (next) moved = next;
    return next;
  });
  if (isErr(written)) return 'closed';
  if (!written.value) return 'all-removed';
  const contentOf = (library: LayoutLibrary): string => JSON.stringify({ ...library, listId: '' });
  if (contentOf(written.value) === contentOf(moved)) {
    try {
      window.localStorage.removeItem(LIBRARY_STORAGE_KEY);
    } catch {
      // Best-effort cleanup
    }
  }
  return written.value;
}

function loadLegacyLayout(): Layout | null {
  const data = backend.loadSync(LEGACY_STORAGE_KEY);
  return validateLoadedData('legacy', data, true);
}

/**
 * Migrate from legacy single-layout storage to library system.
 * Returns the migrated library, or null if no legacy layout exists or the
 * migration failed to persist. When storage holds a library after all, that one
 * stays and is returned, and the legacy layout is left where it is.
 *
 * Atomic sequence:
 *   1. Save the layout blob (can be rolled back via deleteSync on the key).
 *   2. Save the library index (the commit point — a successful library write
 *      makes the layout discoverable on next launch).
 *   3. Delete the legacy key.
 *
 * Failure paths:
 *   - Blob save fails: nothing persisted, legacy key still authoritative,
 *     returns null so the next launch can retry cleanly.
 *   - Library save fails, and storage does not hold the library after all:
 *     roll back the just-written blob so no orphan accumulates across
 *     repeated retries, legacy key still authoritative, returns null. The
 *     in-memory library would make `initializeLayoutLibrary` proceed with an
 *     activeLayoutId whose blob was never persisted.
 */
export async function migrateFromLegacyStorage(): Promise<LayoutLibrary | null> {
  const legacyLayout = loadLegacyLayout();
  if (!legacyLayout) return null;

  const layoutId = generateLayoutId();
  const library = createLibraryWithLayout(layoutId, legacyLayout);

  // 1. Blob first so it can be rolled back if the library write fails.
  const layoutSaveResult = saveLayoutSync(layoutId, legacyLayout);
  if (isErr(layoutSaveResult)) {
    return null;
  }

  // 2. Library commit point.
  const written = await updateStoredLibrary(
    (stored, unlisted) => stored ?? withUnlisted(library, unlisted)
  );
  const held = isOk(written) ? written.value : await loadLibraryAsync();
  if (!held || !findLibraryEntry(held, layoutId)) {
    // Roll back the blob — otherwise a new layoutId gets generated on every
    // retry and orphan blobs accumulate.
    backend.deleteSync(getLayoutStorageKey(layoutId));
    return held;
  }

  // 3. Only now is it safe to drop the legacy key.
  backend.deleteSync(LEGACY_STORAGE_KEY);
  return held;
}

function createLibraryEntry(layoutId: LayoutId, layout: Layout): LayoutEntry {
  const now = Date.now();
  return {
    id: layoutId,
    name: layout.name || DEFAULT_LAYOUT_NAME,
    createdAt: now,
    modifiedAt: now,
    preview: computePreview(layout),
  };
}

function createLibraryWithLayout(layoutId: LayoutId, layout: Layout): LayoutLibrary {
  return {
    version: '1.0',
    activeLayoutId: layoutId,
    settings: {},
    entries: [createLibraryEntry(layoutId, layout)],
    listId: layoutId,
  };
}

async function persistNewLayoutAsync(
  layoutId: string,
  layout: Layout,
  nextIndex: NextIndex<LayoutLibrary>
): Promise<Result<LayoutLibrary, StorageError>> {
  const saved = await saveLayoutAsync(layoutId, layout);
  return isErr(saved) ? saved : updateStoredLibrary(nextIndex);
}

/**
 * Stores the starting layout, unless another tab that starts at the same time
 * stored one first. Two tabs with a library each would overwrite one another,
 * and the tab that lost could not save its layout. Resolves to the library that
 * storage holds.
 */
async function storeStartingLibrary(
  layoutId: string,
  layout: Layout,
  library: LayoutLibrary
): Promise<Result<LayoutLibrary, StorageError>> {
  const written = await tryCatchAsync(
    () =>
      indexedDB.saveLayoutAndIndex(getLayoutStorageKey(layoutId), layout, (stored, unlisted) =>
        stored || libraryOf(unlisted) ? null : library
      ),
    (error): StorageError => storageUnavailable('indexedDB', error)
  );
  if (isErr(written)) {
    const stored = await loadLibraryAsync();
    if (stored) return ok(stored);
    // A layout that the database refuses can still go to localStorage.
    const held = await persistNewLayoutAsync(layoutId, layout, (index, unlisted) => {
      const others = unlisted?.filter(({ id }) => id !== layoutId);
      return index ?? libraryOf(others) ?? library;
    });
    if (isOk(held) && !findLibraryEntry(held.value, layoutId)) {
      await backend.deleteAsync(getLayoutStorageKey(layoutId)).catch(() => {
        // A layout that no entry names only takes up room.
      });
    }
    return held;
  }
  if (!written.value) {
    const found = await updateStoredLibrary((index, unlisted) => {
      return index ?? libraryOf(unlisted) ?? library;
    });
    if (isOk(found)) return found;
    const stored = await loadLibraryAsync();
    return stored ? ok(stored) : found;
  }
  notifyLibraryChanged();
  return ok(library);
}

/**
 * The database was closed when the active layout was read, so it can hold a later
 * save than the copy from localStorage. A save writes only over the `modifiedAt`
 * that its copy starts from, so with another one the app compares the two copies
 * first, as after a save of another tab.
 */
function withUncheckedActiveEntry(library: LayoutLibrary): LayoutLibrary {
  return {
    ...library,
    entries: library.entries.map((entry) =>
      entry.id === library.activeLayoutId ? { ...entry, modifiedAt: entry.modifiedAt - 1 } : entry
    ),
  };
}

let seededThisLoad = false;

/**
 * Whether this page load created the starting layout because no library existed.
 * A migrated library also gets fresh timestamps, so `createdAt` cannot tell.
 */
export function wasLibrarySeededThisLoad(): boolean {
  return seededThisLoad;
}

/** @internal Test-only. */
export function _setLibrarySeededThisLoad(value: boolean): void {
  seededThisLoad = value;
}

function madeWithoutDatabase(): UnlistedLayout[] {
  const id: unknown = backend.loadSyncGeneric(MADE_WITHOUT_DATABASE_KEY);
  return typeof id === 'string' ? [{ id, content: backend.loadSync(getLayoutStorageKey(id)) }] : [];
}

async function listMadeWithoutDatabase(): Promise<LayoutLibrary | null> {
  const made = madeWithoutDatabase();
  if (!libraryOf(made) || isDatabaseMissing()) return null;
  const written = await updateStoredLibrary((stored, unlisted, removed) => {
    const kept = made.filter(({ id }) => !removed?.has(id));
    if (stored) return withUnlisted(stored, kept);
    const library = libraryOf(kept) ?? libraryOf(unlisted);
    return library && withUnlisted(library, unlisted);
  });
  if (isErr(written)) return null;
  backend.deleteSync(MADE_WITHOUT_DATABASE_KEY);
  return written.value;
}

function startWithoutDatabase(): Result<LayoutLibrary, StorageError> {
  const kept = libraryOf(madeWithoutDatabase());
  if (kept) return ok(kept);
  const legacy = loadLegacyLayout();
  const layoutId = generateLayoutId();
  const layout = legacy ?? createStartingLayout();
  const noted = saveToLocalStorage(MADE_WITHOUT_DATABASE_KEY, layoutId);
  const saved = isErr(noted) ? noted : saveLayoutSync(layoutId, layout);
  if (isErr(saved)) return saved;
  seededThisLoad = legacy === null;
  return ok(createLibraryWithLayout(layoutId, layout));
}

async function startWithoutIndex(): Promise<Result<LayoutLibrary, StorageError>> {
  if (isDatabaseMissing()) return startWithoutDatabase();
  const legacy = await migrateFromLegacyStorage();
  if (legacy) return ok(legacy);
  const layoutId = generateLayoutId();
  const layout = createStartingLayout();
  const starting = createLibraryWithLayout(layoutId, layout);
  const library = await storeStartingLibrary(layoutId, layout, starting);
  seededThisLoad = isOk(library) && findLibraryEntry(library.value, layoutId) !== null;
  return library;
}

function readLayoutAtStart(layoutId: string): Promise<Result<Layout | null, StorageError>> {
  return tryCatchAsync(
    () => loadLayoutAsync(layoutId),
    (error): StorageError => storageUnavailable('indexedDB', error)
  );
}

/**
 * Initialize the layout library system.
 * Handles migration from legacy storage if needed.
 * Returns the library and the active layout.
 *
 * Loads from IndexedDB (primary), falling back to localStorage for migration.
 * Called in main.tsx before React mounts to avoid CLS from loading spinners.
 */
export async function initializeLayoutLibrary(): Promise<
  Result<{ library: LayoutLibrary; activeLayout: Layout }, StorageError>
> {
  // Try IndexedDB first (primary), then localStorage fallback, then legacy migration
  const idbLibrary = (await listMadeWithoutDatabase()) ?? (await loadLibraryAsync());
  const localLibrary = idbLibrary ? null : loadLibrary();
  const migrated = localLibrary && (await migrateLocalLibrary(localLibrary));
  const listed = migrated === 'closed' ? localLibrary : migrated;
  const found = idbLibrary ?? (listed === 'all-removed' ? null : listed);
  const started = found ? ok(found) : await startWithoutIndex();
  if (isErr(started)) return started;
  let library = started.value;

  // Load active layout from IndexedDB, then localStorage fallback
  const read = await readLayoutAtStart(library.activeLayoutId);
  if (isErr(read)) return read;
  let activeLayout = read.value;

  if (localLibrary && migrated === 'closed') {
    // The database was closed for the first try, and can be open by now.
    const held = await migrateLocalLibrary(localLibrary);
    if (held !== 'closed') {
      const restarted = held === 'all-removed' ? await startWithoutIndex() : ok(held);
      if (isErr(restarted)) return restarted;
      library = restarted.value;
      const reread = await readLayoutAtStart(library.activeLayoutId);
      if (isErr(reread)) return reread;
      activeLayout = reread.value;
    }
  }

  if (!activeLayout) {
    console.warn(`Active layout ${library.activeLayoutId} not found, attempting recovery`);

    for (const entry of library.entries) {
      const other = await readLayoutAtStart(entry.id);
      if (isErr(other)) return other;
      activeLayout = other.value;
      if (activeLayout) {
        const opened: LayoutLibrary = { ...library, activeLayoutId: entry.id };
        const written = await updateStoredLibrary((stored, unlisted) =>
          withActiveLayoutOf(withUnlisted(opened, unlisted), stored)
        );
        library = isOk(written) ? withEntryOf(opened, written.value) : opened;
        break;
      }
    }

    if (!activeLayout) {
      const layoutId = generateLayoutId();
      const { width: rw, depth: rd, height: rh } = getDefaultDrawerSize();
      const recoveredLayout: Layout = {
        version: '1.0',
        name: 'Recovered layout',
        drawer: { width: gridUnits(rw), depth: gridUnits(rd), height: heightUnits(rh) },
        printBedSize: mm(CONSTRAINTS.PRINT_BED_MM_DEFAULT),
        gridUnitMm: mm(42),
        heightUnitMm: mm(7),
        categories: [{ id: generateCategoryId(), name: 'Default', color: '#6b7280' }],
        layers: [{ id: generateLayerId(), name: 'Layer 1', height: heightUnits(3) }],
        bins: [],
      };

      activeLayout = recoveredLayout;
      // A layout that cannot be read now can still be in storage.
      // reconcileLibraryAsync removes the entries that have no layout.
      const recovered: LayoutLibrary = {
        ...library,
        activeLayoutId: layoutId,
        entries: [...library.entries, createLibraryEntry(layoutId, recoveredLayout)],
      };
      const written = await persistNewLayoutAsync(layoutId, recoveredLayout, (stored, unlisted) =>
        withActiveLayoutOf(withUnlisted(recovered, unlisted), stored)
      );
      if (isErr(written)) return written;
      library = withEntryOf(recovered, written.value);
    }
  }

  return ok({
    library: backend.hasIndexedDBOpened() ? library : withUncheckedActiveEntry(library),
    activeLayout,
  });
}
