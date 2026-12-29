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
import { CONSTRAINTS } from '@/core/constants';
import { computePreview } from './preview';
import { layoutId } from '@/core/types';
import { stampAfter } from '@/shared/utils/editStamp';
import type { Layout, LayoutEntry, LayoutFolder, LayoutLibrary, LayoutPreview } from '@/core/types';
import type { Err, Result, StorageError, LayoutLibraryLimitError } from '@/core/result';
import {
  ok,
  err,
  isErr,
  isOk,
  tryCatchAsync,
  storageNotFound,
  storageCorrupted,
  storageUnavailable,
  layoutLibraryLimit,
  storageNewerCopy,
} from '@/core/result';
import { classifyStorageError } from './errorUtils';
import { inFolderOf } from './libraryFolders';
import { releaseShares, withHeldShares } from './heldShares';
import type { HeldShares } from './heldShares';
import { findLibraryEntry, updateLibraryEntryAtIndex } from './libraryUtils';
import { notifyLibraryChanged } from './librarySync';
import { getLayoutStorageKey, loadLayoutResult, withUnlisted } from '@/core/storage/LayoutService';
import { forgetUnmadeDelete } from './unmadeDeletes';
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
  /** The entry of the layout that the switch saved first. `library` can hold a later one from another tab. */
  savedEntry?: LayoutEntry;
}

/** Result of deleting a layout */
export interface DeleteResult {
  library: LayoutLibrary;
  /** New active ID if deleted layout was active */
  newActiveId?: string;
}

/** Result of renaming a layout entry */
export interface RenameResult {
  library: LayoutLibrary;
  /**
   * Whether this rename is on the stored entry. The entry in `library` cannot
   * tell: a save from another tab can have the same name and time.
   */
  renamed: boolean;
}

/** Result of duplicating a layout */
export interface DuplicateResult extends SaveResult {
  layout: Layout;
}

// Re-export computePreview from its own module (extracted to break
// circular dependency with SnapshotService)
export { computePreview } from './preview';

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

interface SavedEntry {
  readonly id: string;
  /**
   * `library` when the save brings a folder of its own, as a pulled layout
   * does. That folder can be one that has not arrived yet. When storage already
   * holds that save, another tab pulled it first, and its folder counts.
   */
  readonly folderFrom: 'stored' | 'library';
}

/** Storage never had the folders of `own` when it holds a list that another tab started. */
function withOwnFolders(
  stored: readonly LayoutFolder[] = [],
  own: readonly LayoutFolder[] = []
): LayoutFolder[] {
  const known = new Set(stored.map(({ id }) => id));
  return [...stored, ...own.filter(({ id }) => !known.has(id))];
}

/**
 * What the store takes after a write of `library`. Sync sends no delete when the
 * store goes to another list, and this write can hold a delete by a person. The
 * catch-up that the write starts brings the stored list.
 */
export function inListOf(library: LayoutLibrary, written: LayoutLibrary): LayoutLibrary {
  return { ...written, listId: library.listId };
}

function withEntry(library: LayoutLibrary, entry: LayoutEntry): LayoutLibrary {
  if (findLibraryEntry(library, entry.id)) return library;
  return { ...library, entries: [...library.entries, entry] };
}

function withClosingEntry(library: LayoutLibrary, written: LayoutLibrary): LayoutLibrary {
  const closing = findLibraryEntry(library, library.activeLayoutId)?.entry;
  return closing ? withEntry(written, closing) : written;
}

/**
 * `library` with the entries of the other layouts brought up to `stored`: an
 * entry that another tab saved later stays as stored, and an entry that only
 * storage holds stays in the index. A save then never moves another layout
 * back to an older save, which would let a stale copy of that layout pass the
 * check in {@link saveLayoutAndLibrary}.
 *
 * The folders come from `stored`, because folder operations write them there
 * themselves: a list in `library` that differs is older, or could not be saved.
 * So does the folder of an entry with the stored time. A folder delete that sync
 * pulls moves layouts to the parent folder and leaves their times alone, so
 * equal times do not mean equal folders.
 *
 * @param saved - The layout whose entry in `library` is the one to keep
 */
export function withStoredEntries(
  library: LayoutLibrary,
  stored: LayoutLibrary | null,
  saved?: SavedEntry
): LayoutLibrary {
  if (!stored) return library;
  const storedById = new Map(stored.entries.map((entry) => [entry.id, entry]));
  const isSameList = stored.listId === library.listId;
  const isDeletedElsewhere = ({ id }: LayoutEntry): boolean =>
    isSameList && !storedById.has(id) && id !== saved?.id && id !== library.activeLayoutId;
  const listed = library.entries.filter((entry) => !isDeletedElsewhere(entry));
  const entries = listed.map((entry) => {
    const storedEntry = storedById.get(entry.id);
    if (!storedEntry) return entry;
    const own = entry.id === saved?.id;
    if (!own && storedEntry.modifiedAt > entry.modifiedAt) return storedEntry;
    const sameSave = storedEntry.modifiedAt === entry.modifiedAt;
    const kept =
      sameSave || (own && saved.folderFrom === 'stored') ? inFolderOf(entry, storedEntry) : entry;
    return { ...kept, cloudShare: storedEntry.cloudShare };
  });
  const known = new Set(library.entries.map((entry) => entry.id));
  const onlyStored = stored.entries.filter((entry) => !known.has(entry.id));
  return { ...withStoredFolders(library, stored), entries: [...entries, ...onlyStored] };
}

export function withStoredFolders(
  library: LayoutLibrary,
  stored: LayoutLibrary | null
): LayoutLibrary {
  if (!stored) return library;
  const { folders: ownFolders, ...rest } = library;
  const isSameList = stored.listId === library.listId;
  const folders = isSameList ? stored.folders : withOwnFolders(stored.folders, ownFolders);
  return {
    ...rest,
    // A third tab that still holds the list of `library` would take each item
    // that `library` lacks for a deleted one.
    listId: stored.listId ?? library.listId,
    ...(folders ? { folders } : {}),
  };
}

/**
 * Writes `library` over the stored index, and keeps what another tab saved
 * after this tab read it. Resolves to the library it wrote.
 *
 * @param change - Made to `library` once it has the other tabs' later saves, in
 *   the transaction that writes it. A change that removes or moves an entry goes
 *   here: made to `library` before the call, a later save would undo it.
 */
export async function saveLibraryOverStored(
  library: LayoutLibrary,
  change: (current: LayoutLibrary) => LayoutLibrary = (current) => current
): Promise<Result<LayoutLibrary, StorageError>> {
  return changeStoredLibrary(library, (current) => ok(change(current)));
}

export async function changeStoredLibrary<E>(
  library: LayoutLibrary,
  change: (current: LayoutLibrary, stored: LayoutLibrary | null) => Result<LayoutLibrary, E>
): Promise<Result<LayoutLibrary, StorageError | E>> {
  const used: HeldShares = new Map();
  const run: { refused?: Err<E> } = {};
  const written = await tryCatchAsync(
    () =>
      indexedDB.updateLibraryIndex((stored, unlisted) => {
        const listed = withUnlisted(library, unlisted);
        const merged = withStoredEntries(listed, stored && withHeldShares(stored, used));
        const changed = change(merged, stored);
        run.refused = isErr(changed) ? changed : undefined;
        return isOk(changed) ? changed.value : null;
      }),
    (error) => classifyStorageError(error, 'indexedDB')
  );
  if (isErr(written)) return written;
  if (!written.value) return run.refused ?? err(storageUnavailable('indexedDB'));
  releaseShares(used);
  notifyLibraryChanged();
  return ok(inListOf(library, written.value));
}

/**
 * Writes a layout and the library that describes it, and resolves to the
 * library it wrote. One transaction holds both writes, and it writes nothing
 * when `undoes` says that the write would undo the save that the stored entry
 * for the layout describes.
 */
async function saveLayoutAndLibrary(
  saved: SavedEntry,
  layout: Layout,
  library: LayoutLibrary,
  undoes: (storedEntry: LayoutEntry) => boolean
): Promise<Result<LayoutLibrary, StorageError>> {
  const key = getLayoutStorageKey(saved.id);
  const used: HeldShares = new Map();
  const written = await tryCatchAsync(
    () =>
      indexedDB.saveLayoutAndIndex(key, layout, (stored, unlisted) => {
        const storedEntry = stored?.entries.find((entry) => entry.id === saved.id);
        if (storedEntry && undoes(storedEntry)) return null;
        const listed = withUnlisted(library, unlisted);
        return withStoredEntries(listed, stored && withHeldShares(stored, used), saved);
      }),
    (error) => classifyStorageError(error, 'indexedDB')
  );
  if (isErr(written)) return written;
  if (!written.value) return err(storageNewerCopy(key));
  releaseShares(used);
  notifyLibraryChanged();
  return ok(inListOf(library, written.value));
}

/**
 * Saves a copy of a layout that sync pulled, and `library` with its entry. When
 * storage holds a save of the layout later than `latestKnown`, nothing is
 * written and the result is `STORAGE_NEWER_COPY`.
 *
 * Returns the library it wrote. Entries that another tab saved later come from
 * storage.
 */
export function savePulledLayout(
  layoutId: string,
  layout: Layout,
  library: LayoutLibrary,
  latestKnown: number
): Promise<Result<LayoutLibrary, StorageError>> {
  return saveLayoutAndLibrary(
    { id: layoutId, folderFrom: 'library' },
    layout,
    library,
    (storedEntry) => storedEntry.modifiedAt > latestKnown
  );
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

  // The write runs also when this open fails. It opens the database again, and an
  // older copy in there would hide a save that only localStorage holds.
  const opened = (await backend.getStorageBackend()) === 'indexeddb';
  // A save other than the base came from another tab, after this copy was read.
  const saved = await saveLayoutAndLibrary(
    { id: layoutId, folderFrom: 'stored' },
    layout,
    updatedLibrary,
    (storedEntry) => storedEntry.modifiedAt !== base
  );
  if (isErr(saved)) {
    const unsaved = !opened && saved.error.code !== 'STORAGE_NEWER_COPY';
    const kept = unsaved ? backend.saveSync(getLayoutStorageKey(layoutId), layout) : ok(undefined);
    return isErr(kept) ? kept : saved;
  }

  return ok({
    layoutId,
    entry: findLibraryEntry(saved.value, layoutId)?.entry ?? updatedLibrary.entries[found.index],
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

  const librarySaveResult = await saveLibraryOverStored(
    { ...library, ...(options.activate ? { activeLayoutId: layoutId } : {}) },
    (current) => ({
      ...current,
      entries: [...current.entries.filter(({ id }) => id !== layoutId), entry],
    })
  );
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
    library: withClosingEntry(library, librarySaveResult.value),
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

  const isActive = library.activeLayoutId === layoutId;

  // Save the updated library BEFORE deleting the blob. If the library save
  // fails, the blob is still intact and the library still references it, so
  // the user can retry cleanly. The reverse ordering (blob first) leaves the
  // library pointing to a deleted blob if the library save fails.
  const librarySaveResult = await changeStoredLibrary<StorageError>(library, (current, stored) => {
    const entries = current.entries.filter((e) => e.id !== layoutId);
    // An entry that only this tab has can be of a layout with no document.
    const next = entries.find(({ id }) => !stored || findLibraryEntry(stored, id));
    if (!next) {
      return err(storageCorrupted('library', ['Cannot delete the last layout']));
    }
    forgetUnmadeDelete(layoutId);
    const activeLayoutId = isActive ? next.id : current.activeLayoutId;
    return ok({ ...current, activeLayoutId, entries });
  });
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
    library: librarySaveResult.value,
    newActiveId: isActive ? librarySaveResult.value.activeLayoutId : undefined,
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
  library: LayoutLibrary,
  name?: string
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
    name: name ?? layoutCopyName(sourceLayout.name),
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
 * Saves `unsaved` with metadata, updates activeLayoutId, and loads the target
 * layout.
 *
 * @param unsaved - The layout that closes, or null when storage holds it already
 * @param toId - Target layout ID to switch to
 * @param library - Current library state
 *
 * @example
 * ```ts
 * const result = await switchActiveLayout({ id: activeLayoutId, layout }, targetId, library);
 * if (isOk(result)) {
 *   setLibrary(result.value.library);
 *   importLayout(result.value.targetLayout, toId, 'init');
 *   clearHistory();
 *   clearSelection();
 * }
 * ```
 */
export async function switchActiveLayout(
  unsaved: { readonly id: string; readonly layout: Layout } | null,
  toId: string,
  library: LayoutLibrary
): Promise<Result<SwitchResult, StorageError>> {
  const targetEntry = library.entries.find((e) => e.id === toId);
  if (!targetEntry) {
    return err(storageNotFound(getLayoutStorageKey(toId)));
  }

  let updatedLibrary = library;
  let savedEntry: LayoutEntry | undefined;
  if (unsaved && library.entries.some((e) => e.id === unsaved.id)) {
    const saveResult = await saveLayoutWithMetadata(unsaved.id, unsaved.layout, library);
    if (isErr(saveResult)) {
      // Current layout save failed - don't proceed with switch
      return saveResult;
    }
    updatedLibrary = saveResult.value.library;
    savedEntry = saveResult.value.entry;
  }

  let target = await loadLayoutResult(toId);
  if (isErr(target)) return target;

  // The save above drops an entry that another tab took out, but this layout opens now.
  const written = await saveLibraryOverStored({
    ...withEntry(updatedLibrary, targetEntry),
    activeLayoutId: layoutId(toId),
  });
  if (isErr(written)) return written;

  // Another tab can save the target between the two steps. An old copy under
  // the new entry would pass the check of the next save, and undo that work.
  const writtenEntry = written.value.entries.find((e) => e.id === toId) ?? targetEntry;
  if (writtenEntry.modifiedAt !== targetEntry.modifiedAt) {
    target = await loadLayoutResult(toId);
    if (isErr(target)) return target;
  }

  return ok({
    library: withClosingEntry(updatedLibrary, written.value),
    targetLayout: target.value,
    targetEntry: writtenEntry,
    ...(savedEntry ? { savedEntry } : {}),
  });
}

/**
 * Rename a layout entry on the stored index.
 *
 * An entry that another tab saved after `library` was read stays as it is. With
 * the time of the rename on it, an older copy of the layout would pass the check
 * of {@link saveLayoutWithMetadata} and undo that save.
 *
 * A failed write is logged and is no error: the result is then `library` with
 * the new name, for a later save to store.
 *
 * @param layoutId - Layout ID to rename
 * @param newName - New name for the layout
 * @param library - Current library state
 */
export async function renameLayoutEntry(
  layoutId: string,
  newName: string,
  library: LayoutLibrary
): Promise<Result<RenameResult, StorageError>> {
  const found = findLibraryEntry(library, layoutId);
  if (!found) {
    return err(storageNotFound(getLayoutStorageKey(layoutId)));
  }

  const base = found.entry.modifiedAt;
  const update = {
    name: newName.slice(0, CONSTRAINTS.NAME_MAX_LENGTH),
    modifiedAt: stampAfter(base),
  };
  let renamed = false;

  const written = await saveLibraryOverStored(library, (current) => {
    const entry = findLibraryEntry(current, layoutId);
    renamed = entry?.entry.modifiedAt === base;
    return entry && renamed ? updateLibraryEntryAtIndex(current, entry.index, update) : current;
  });
  if (isOk(written)) return ok({ library: written.value, renamed });
  console.warn('[LayoutManager] Background library save failed:', written.error);
  return ok({ library: updateLibraryEntryAtIndex(library, found.index, update), renamed: false });
}
