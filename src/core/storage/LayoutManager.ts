/**
 * LayoutManager - Atomic layout operations with library synchronization.
 *
 * This is the primary API for layout CRUD operations. All operations:
 * - Save layout data atomically with library metadata
 * - Compute preview automatically
 * - Update timestamps automatically
 * - Return Result<T, E> for explicit error handling
 *
 * This module consolidates the previously scattered pattern of:
 *   saveLayoutAsync() → updateEntry() → saveLibrary()
 * into single atomic operations that are easier to use correctly.
 *
 * @example Save current layout:
 * ```ts
 * const result = await saveLayoutWithMetadata(layoutId, layout, library);
 * if (isOk(result)) {
 *   setLibrary(result.value.library); // Sync store with persisted state
 * }
 * ```
 */

import * as backend from './backend';
import { deleteSnapshotsForLayout } from './SnapshotService';
import * as indexedDB from './backends/indexedDB';
import { generateLayoutId } from '@/shared/utils';
import { CONSTRAINTS, SHARED_PREVIEW_ID } from '@/core/constants';
import { computePreview } from './preview';
import { layoutId } from '@/core/types';
import { stampAfter } from '@/shared/utils/editStamp';
import type {
  Layout,
  LayoutEntry,
  LayoutLibrary,
  LayoutPreview,
  CloudShareInfo,
} from '@/core/types';
import type { Result, StorageError, LayoutLibraryLimitError } from '@/core/result';
import {
  ok,
  err,
  isErr,
  tryCatchAsync,
  storageNotFound,
  storageCorrupted,
  storageUnavailable,
  layoutLibraryLimit,
  storageNewerCopy,
} from '@/core/result';
import { classifyStorageError } from './errorUtils';
import { findLibraryEntry, updateLibraryEntryAtIndex } from './libraryUtils';
import { notifyLibraryChanged } from './librarySync';
import { ACTIVE_ID_STORAGE_KEY } from './storageKeys';
import { getLayoutStorageKey, loadLayoutResult } from './LayoutService';
import { layoutCopyName } from '@/core/layoutNames';
/** Options for saving a layout */
export interface SaveLayoutOptions {
  /** Custom name (defaults to layout.name) */
  name?: string;
  /** Skip preview computation (useful when preview is pre-computed) */
  skipPreview?: boolean;
  /** Pre-computed preview (use with skipPreview: true) */
  preview?: LayoutPreview;
  /**
   * The `modifiedAt` of the stored save that `layout` starts from, when the
   * entry in `library` no longer says it: a copy of a layout that closed.
   */
  baseModifiedAt?: number;
}

/** Result of a successful save operation */
export interface SaveResult {
  layoutId: string;
  entry: LayoutEntry;
  library: LayoutLibrary;
}

/** Options for creating a new layout */
export interface CreateLayoutOptions extends SaveLayoutOptions {
  /** Author name for the entry */
  author?: string;
  /** ForkedFrom info for imports */
  forkedFrom?: { name: string; author?: string };
  /** Make the new layout the library's active layout (callers that open it right away). */
  activate?: boolean;
}

/** Result of creating a new layout */
export interface CreateResult extends SaveResult {
  layout: Layout;
}

/** Result of switching layouts */
export interface SwitchResult {
  library: LayoutLibrary;
  targetLayout: Layout;
  targetEntry: LayoutEntry;
}

/** Result of deleting a layout */
export interface DeleteResult {
  library: LayoutLibrary;
  /** New active ID if deleted layout was active */
  newActiveId?: string;
}

/** Result of duplicating a layout */
export interface DuplicateResult extends SaveResult {
  layout: Layout;
}

// Re-export computePreview from its own module (extracted to break
// circular dependency with SnapshotService)
export { computePreview } from './preview';
/**
 * Save library to IndexedDB (primary) with localStorage stub for activeLayoutId.
 * Use this from async callers that can await the result.
 */
async function saveLibraryAsync(library: LayoutLibrary): Promise<Result<void, StorageError>> {
  const result = await tryCatchAsync(
    () => indexedDB.saveLibraryIndex(library),
    (error) => classifyStorageError(error, 'indexedDB')
  );

  if (isErr(result)) return result;
  announceSavedLibrary(library);
  return ok(undefined);
}

function announceSavedLibrary(library: LayoutLibrary): void {
  // Best-effort: keep activeLayoutId in localStorage for cross-tab recovery.
  // Uses raw setItem (not JSON) since this is a simple recovery breadcrumb.
  try {
    window.localStorage.setItem(ACTIVE_ID_STORAGE_KEY, library.activeLayoutId);
  } catch {
    // localStorage may be full; IndexedDB holds the authoritative data
  }
  notifyLibraryChanged();
}

/**
 * Save library to IndexedDB in the background (fire-and-forget).
 * Use this from sync callers that cannot await. Falls back silently on error.
 */
function saveLibraryFireAndForget(library: LayoutLibrary): void {
  indexedDB
    .saveLibraryIndex(library)
    .then(() => {
      notifyLibraryChanged();
    })
    .catch((error: unknown) => {
      console.warn('[LayoutManager] Background library save failed:', error);
    });
  // Best-effort: keep activeLayoutId in localStorage for cross-tab recovery
  try {
    window.localStorage.setItem(ACTIVE_ID_STORAGE_KEY, library.activeLayoutId);
  } catch {
    // Best-effort
  }
}

/**
 * Save layout to storage (IndexedDB + localStorage).
 */
async function saveLayoutInternal(
  layoutId: string,
  layout: Layout
): Promise<Result<void, StorageError>> {
  const key = getLayoutStorageKey(layoutId);
  return backend.saveAsync(key, layout);
}

/**
 * `library` with the entries of the other layouts brought up to `stored`: an
 * entry that another tab saved later stays as stored, and an entry that only
 * storage holds stays in the index. A save then never moves another layout
 * back to an older save, which would let a stale copy of that layout pass the
 * check in {@link saveLayoutAndLibrary}.
 */
function withStoredEntries(
  library: LayoutLibrary,
  stored: LayoutLibrary | null,
  layoutId: string
): LayoutLibrary {
  if (!stored) return library;
  const storedById = new Map(stored.entries.map((entry) => [entry.id, entry]));
  const entries = library.entries.map((entry) => {
    const storedEntry = storedById.get(entry.id);
    return entry.id !== layoutId && storedEntry && storedEntry.modifiedAt > entry.modifiedAt
      ? storedEntry
      : entry;
  });
  const known = new Set(library.entries.map((entry) => entry.id));
  const onlyStored = stored.entries.filter((entry) => !known.has(entry.id));
  return { ...library, entries: [...entries, ...onlyStored] };
}

/**
 * Writes a layout and the library that describes it, and resolves to the
 * library it wrote. With IndexedDB, one transaction holds both writes, and it
 * writes nothing when the stored entry for the layout has a `modifiedAt` other
 * than `baseModifiedAt`: another tab saved the layout after this copy was
 * read, and this write would undo it.
 */
async function saveLayoutAndLibrary(
  layoutId: string,
  layout: Layout,
  library: LayoutLibrary,
  baseModifiedAt: number
): Promise<Result<LayoutLibrary, StorageError>> {
  if ((await backend.getStorageBackend()) !== 'indexeddb') {
    const saved = await saveLayoutInternal(layoutId, layout);
    if (isErr(saved)) return saved;
    const indexed = await saveLibraryAsync(library);
    return isErr(indexed) ? indexed : ok(library);
  }

  const key = getLayoutStorageKey(layoutId);
  const written = await tryCatchAsync(
    () =>
      indexedDB.saveLayoutAndIndex(key, layout, (stored) => {
        const storedEntry = stored?.entries.find((entry) => entry.id === layoutId);
        if (storedEntry && storedEntry.modifiedAt !== baseModifiedAt) return null;
        return withStoredEntries(library, stored, layoutId);
      }),
    (error) => classifyStorageError(error, 'indexedDB')
  );
  if (isErr(written)) return written;
  if (!written.value) return err(storageNewerCopy(key));
  announceSavedLibrary(written.value);
  return ok(written.value);
}

/**
 * Delete layout from storage (both IndexedDB and localStorage).
 */
async function deleteLayoutInternal(layoutId: string): Promise<Result<void, StorageError>> {
  const key = getLayoutStorageKey(layoutId);

  return tryCatchAsync(
    () => backend.deleteAsync(key),
    (error): StorageError => storageUnavailable('indexedDB', error)
  );
}
/**
 * Save a layout atomically with library metadata update.
 *
 * This is the PRIMARY method for saving existing layouts. It:
 * 1. Computes preview from layout data (unless skipPreview is true)
 * 2. Updates library entry with new metadata (name, modifiedAt, preview)
 * 3. Saves layout data and the library index
 *
 * `library` must hold the entry as it was when `layout` was read from
 * storage: its `modifiedAt` is the save this copy starts from, unless
 * `options.baseModifiedAt` names it. When storage holds another save of the
 * layout, nothing is written and the result is `STORAGE_NEWER_COPY`.
 *
 * Returns the library it wrote for syncing with the store. Entries that
 * another tab saved later come from storage.
 *
 * @param layoutId - ID of the layout to save
 * @param layout - Layout data to save
 * @param library - Current library state (will be updated and persisted)
 * @param options - Optional name override, preview skip, etc.
 *
 * @example
 * ```ts
 * const result = await saveLayoutWithMetadata(activeLayoutId, layout, library);
 * if (isOk(result)) {
 *   setLibrary(result.value.library);
 * } else {
 *   addToast(getUserMessage(result.error), 'error');
 * }
 * ```
 */
export async function saveLayoutWithMetadata(
  layoutId: string,
  layout: Layout,
  library: LayoutLibrary,
  options: SaveLayoutOptions = {}
): Promise<Result<SaveResult, StorageError>> {
  const found = findLibraryEntry(library, layoutId);
  if (!found) {
    return err(storageNotFound(getLayoutStorageKey(layoutId)));
  }

  const now = Date.now();
  const preview = options.skipPreview
    ? (options.preview ?? found.entry.preview)
    : computePreview(layout);
  const base = options.baseModifiedAt ?? found.entry.modifiedAt;

  const updatedLibrary = updateLibraryEntryAtIndex(library, found.index, {
    name: (options.name ?? layout.name).slice(0, CONSTRAINTS.NAME_MAX_LENGTH),
    modifiedAt: stampAfter(Math.max(base, found.entry.modifiedAt), now),
    preview,
  });
  const updatedEntry = updatedLibrary.entries[found.index];

  const saved = await saveLayoutAndLibrary(layoutId, layout, updatedLibrary, base);
  if (isErr(saved)) return saved;

  return ok({
    layoutId,
    entry: updatedEntry,
    library: saved.value,
  });
}

/**
 * Create a new layout entry in the library.
 *
 * This is for creating NEW layouts (not updating existing ones). It:
 * 1. Generates a new layout ID (or uses provided one)
 * 2. Saves layout data to storage
 * 3. Creates a new library entry
 * 4. Saves the updated library
 *
 * @param layout - Layout data to save
 * @param library - Current library state
 * @param options - Author name, forkedFrom info, etc.
 *
 * @example
 * ```ts
 * const newLayout = createDefaultLayout();
 * const result = await createLayoutEntry(newLayout, library, { author: 'me' });
 * if (isOk(result)) {
 *   setLibrary(result.value.library);
 *   importLayout(result.value.layout, result.value.layoutId, 'init');
 * }
 * ```
 */
export async function createLayoutEntry(
  layout: Layout,
  library: LayoutLibrary,
  options: CreateLayoutOptions = {}
): Promise<Result<CreateResult, StorageError | LayoutLibraryLimitError>> {
  if (library.entries.length >= CONSTRAINTS.LAYOUTS_MAX) {
    return err(layoutLibraryLimit(library.entries.length, CONSTRAINTS.LAYOUTS_MAX));
  }

  const layoutId = generateLayoutId();
  const now = Date.now();

  const saveResult = await saveLayoutInternal(layoutId, layout);
  if (isErr(saveResult)) {
    return saveResult;
  }

  const entry: LayoutEntry = {
    id: layoutId,
    name: (options.name ?? layout.name).slice(0, CONSTRAINTS.NAME_MAX_LENGTH),
    createdAt: now,
    modifiedAt: now,
    author: options.author ?? library.settings.authorName,
    preview: options.skipPreview
      ? (options.preview ?? computePreview(layout))
      : computePreview(layout),
  };

  if (options.forkedFrom) {
    entry.forkedFrom = options.forkedFrom;
  }

  const updatedLibrary: LayoutLibrary = {
    ...library,
    entries: [...library.entries, entry],
    ...(options.activate ? { activeLayoutId: layoutId } : {}),
  };

  const librarySaveResult = await saveLibraryAsync(updatedLibrary);
  if (isErr(librarySaveResult)) {
    // Rollback: delete the layout we just saved
    await deleteLayoutInternal(layoutId).catch(() => {
      // Ignore rollback errors - layout data is orphaned but not harmful
    });
    return librarySaveResult;
  }

  return ok({
    layoutId,
    entry,
    library: updatedLibrary,
    layout,
  });
}

/**
 * Delete a layout and its library entry atomically.
 *
 * Handles switching active layout if needed.
 * Cannot delete the last layout (returns error).
 *
 * @param layoutId - ID of the layout to delete
 * @param library - Current library state
 *
 * @example
 * ```ts
 * const result = await deleteLayoutWithEntry(layoutId, library);
 * if (isOk(result)) {
 *   setLibrary(result.value.library);
 *   if (result.value.newActiveId) {
 *     // Need to switch to a different layout
 *     await switchToLayout(result.value.newActiveId);
 *   }
 * }
 * ```
 */
export async function deleteLayoutWithEntry(
  layoutId: string,
  library: LayoutLibrary
): Promise<Result<DeleteResult, StorageError>> {
  if (library.entries.length <= 1) {
    return err(storageCorrupted('library', ['Cannot delete the last layout']));
  }

  const found = findLibraryEntry(library, layoutId);
  if (!found) {
    return err(storageNotFound(getLayoutStorageKey(layoutId)));
  }

  const remainingEntries = library.entries.filter((e) => e.id !== layoutId);
  let newActiveId: string | undefined;

  // If deleting active layout, switch to first remaining
  let activeLayoutId = library.activeLayoutId;
  if (activeLayoutId === layoutId) {
    activeLayoutId = remainingEntries[0].id;
    newActiveId = activeLayoutId;
  }

  const updatedLibrary: LayoutLibrary = {
    ...library,
    activeLayoutId,
    entries: remainingEntries,
  };

  // Save the updated library BEFORE deleting the blob. If the library save
  // fails, the blob is still intact and the library still references it, so
  // the user can retry cleanly. The reverse ordering (blob first) leaves the
  // library pointing to a deleted blob if the library save fails.
  const librarySaveResult = await saveLibraryAsync(updatedLibrary);
  if (isErr(librarySaveResult)) {
    return librarySaveResult;
  }

  // Library has been committed — the deletion is user-visible regardless of
  // what happens to the blob. Treat blob deletion as best-effort so the
  // caller still receives the updated library (and newActiveId, if the
  // deleted layout was active) and can update its in-memory state to match
  // the persisted library. The orphan blob is harmless (nothing references
  // it in the library) but is NOT automatically cleaned up — reconciliation
  // only removes library entries that point to missing blobs, not the reverse.
  const deleteResult = await deleteLayoutInternal(layoutId);
  if (isErr(deleteResult)) {
    console.warn(
      `[LayoutManager] deleteLayoutWithEntry: library updated but blob ${layoutId} failed to delete; an orphaned blob remains in storage until explicitly cleared`,
      deleteResult.error
    );
  }

  // Delete associated snapshots (fire-and-forget, non-critical)
  void deleteSnapshotsForLayout(layoutId).catch(() => {
    // Snapshot cleanup is best-effort; orphaned snapshots don't cause issues
  });

  return ok({
    library: updatedLibrary,
    newActiveId,
  });
}

/**
 * Duplicate a layout atomically.
 *
 * Creates a new layout entry named with the translated "(copy)" suffix.
 *
 * @param sourceId - ID of the layout to duplicate
 * @param library - Current library state
 *
 * @example
 * ```ts
 * const result = await duplicateLayoutEntry(layoutId, library);
 * if (isOk(result)) {
 *   setLibrary(result.value.library);
 *   addToast(`Duplicated as "${result.value.entry.name}"`, 'success');
 * }
 * ```
 */
export async function duplicateLayoutEntry(
  sourceId: string,
  library: LayoutLibrary
): Promise<Result<DuplicateResult, StorageError | LayoutLibraryLimitError>> {
  if (library.entries.length >= CONSTRAINTS.LAYOUTS_MAX) {
    return err(layoutLibraryLimit(library.entries.length, CONSTRAINTS.LAYOUTS_MAX));
  }

  const sourceEntry = library.entries.find((e) => e.id === sourceId);
  if (!sourceEntry) {
    return err(storageNotFound(getLayoutStorageKey(sourceId)));
  }

  const loadResult = await loadLayoutResult(sourceId);
  if (isErr(loadResult)) {
    return loadResult;
  }
  const sourceLayout = loadResult.value;

  const newLayout: Layout = {
    ...sourceLayout,
    name: layoutCopyName(sourceLayout.name),
  };

  const createResult = await createLayoutEntry(newLayout, library, {
    author: library.settings.authorName,
  });

  if (isErr(createResult)) {
    return createResult;
  }

  return ok({
    ...createResult.value,
    layout: newLayout,
  });
}

/**
 * Switch active layout atomically.
 *
 * Saves the current layout with metadata, updates activeLayoutId,
 * and loads the target layout.
 *
 * @param fromId - Current layout ID
 * @param fromLayout - Current layout data to save
 * @param toId - Target layout ID to switch to
 * @param library - Current library state
 *
 * @example
 * ```ts
 * const result = await switchActiveLayout(activeLayoutId, layout, targetId, library);
 * if (isOk(result)) {
 *   setLibrary(result.value.library);
 *   importLayout(result.value.targetLayout, toId, 'init');
 *   clearHistory();
 *   clearSelection();
 * }
 * ```
 */
export async function switchActiveLayout(
  fromId: string,
  fromLayout: Layout,
  toId: string,
  library: LayoutLibrary
): Promise<Result<SwitchResult, StorageError>> {
  const targetEntry = library.entries.find((e) => e.id === toId);
  if (!targetEntry) {
    return err(storageNotFound(getLayoutStorageKey(toId)));
  }

  let updatedLibrary = library;
  const fromEntry = library.entries.find((e) => e.id === fromId);
  if (fromId !== SHARED_PREVIEW_ID && fromEntry) {
    const saveResult = await saveLayoutWithMetadata(fromId, fromLayout, library);
    if (isErr(saveResult)) {
      // Current layout save failed - don't proceed with switch
      return saveResult;
    }
    updatedLibrary = saveResult.value.library;
  }

  const loadResult = await loadLayoutResult(toId);
  if (isErr(loadResult)) {
    return loadResult;
  }

  updatedLibrary = {
    ...updatedLibrary,
    activeLayoutId: layoutId(toId),
  };

  const librarySaveResult = await saveLibraryAsync(updatedLibrary);
  if (isErr(librarySaveResult)) {
    return librarySaveResult;
  }

  return ok({
    library: updatedLibrary,
    targetLayout: loadResult.value,
    targetEntry,
  });
}

/**
 * Update cloud share info for a layout entry atomically.
 *
 * @param layoutId - Layout ID to update
 * @param cloudShare - Cloud share info to set (or undefined to clear)
 * @param library - Current library state
 */
export function updateCloudShare(
  layoutId: string,
  cloudShare: CloudShareInfo | undefined,
  library: LayoutLibrary
): Result<LayoutLibrary, StorageError> {
  const found = findLibraryEntry(library, layoutId);
  if (!found) {
    return err(storageNotFound(getLayoutStorageKey(layoutId)));
  }

  const updatedLibrary = updateLibraryEntryAtIndex(library, found.index, {
    cloudShare,
  });

  saveLibraryFireAndForget(updatedLibrary);

  return ok(updatedLibrary);
}

/**
 * Rename a layout entry atomically.
 *
 * @param layoutId - Layout ID to rename
 * @param newName - New name for the layout
 * @param library - Current library state
 */
export function renameLayoutEntry(
  layoutId: string,
  newName: string,
  library: LayoutLibrary
): Result<LayoutLibrary, StorageError> {
  const found = findLibraryEntry(library, layoutId);
  if (!found) {
    return err(storageNotFound(getLayoutStorageKey(layoutId)));
  }

  const updatedLibrary = updateLibraryEntryAtIndex(library, found.index, {
    name: newName.slice(0, CONSTRAINTS.NAME_MAX_LENGTH),
    modifiedAt: stampAfter(found.entry.modifiedAt),
  });

  saveLibraryFireAndForget(updatedLibrary);

  return ok(updatedLibrary);
}
