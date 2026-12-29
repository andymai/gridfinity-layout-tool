import { CONSTRAINTS } from '@/core/constants';
import { err, isErr, layoutLibraryLimit, ok, tryCatchAsync } from '@/core/result';
import type { LayoutLibraryLimitError, Result, StorageError } from '@/core/result';
import type { LayoutEntry, LayoutLibrary } from '@/core/types';
import { stampForRestore } from '@/shared/utils/editStamp';
import * as backend from './backend';
import { putBackLayoutAndIndex, takeLayoutAndIndex } from './backends/indexedDB';
import type { StoredLayout } from './backends/indexedDB';
import { classifyStorageError } from './errorUtils';
import { releaseShares, withHeldShares } from './heldShares';
import type { HeldShares } from './heldShares';
import { inListOf, withStoredFolders } from '@/core/storage/LayoutManager';
import { getLayoutStorageKey, withUnlisted } from '@/core/storage/LayoutService';
import { liftFromDeletedFolders } from '@/core/storage/libraryFolders';
import { notifyLibraryChanged } from './librarySync';
import { forgetUnmadeDelete } from './unmadeDeletes';

/** All that a delete of a layout removes from this device. */
export interface LayoutCopy extends StoredLayout {
  readonly entry: LayoutEntry;
}

/**
 * The stored entries without `id`. An entry that only this tab lists went with a
 * delete in another tab, so it stays gone, but the open layout keeps its entry:
 * its edits cannot be saved without one.
 */
function otherEntries(
  library: LayoutLibrary,
  stored: LayoutLibrary | null,
  id: string
): LayoutEntry[] {
  const entries = (stored ?? library).entries.filter((entry) => entry.id !== id);
  const open = library.entries.find((entry) => entry.id === library.activeLayoutId);
  const listed = open === undefined || open.id === id || entries.some(({ id }) => id === open.id);
  return listed ? entries : [...entries, open];
}

/**
 * Deletes a layout and keeps the copy that {@link restoreLayout} puts back.
 * `stays` gets the stored entry in the transaction that deletes, so a save from
 * another tab lands before the check or finds the layout gone. Resolves to null
 * when `stays` refuses, or when storage has no such layout.
 */
export async function deleteLayoutToRestore(
  id: string,
  library: LayoutLibrary,
  stays: (entry: LayoutEntry) => boolean
): Promise<Result<{ library: LayoutLibrary; copy: LayoutCopy } | null, StorageError>> {
  const key = getLayoutStorageKey(id);
  const used: HeldShares = new Map();
  let entry: LayoutEntry | undefined;
  const gone = await tryCatchAsync(
    () =>
      takeLayoutAndIndex(key, id, backend.loadSync(key), (read) => {
        const stored = read && withHeldShares(read, used);
        entry = stored?.entries.find((one) => one.id === id);
        if (stored === null || entry === undefined || !stays(entry)) return null;
        const entries = otherEntries(library, stored, id);
        if (entries.length === 0) return null;
        forgetUnmadeDelete(id);
        return { ...withStoredFolders(library, stored), entries };
      }),
    (error) => classifyStorageError(error, 'indexedDB')
  );
  if (isErr(gone)) return gone;
  if (gone.value === null || entry === undefined) return ok(null);
  releaseShares(used);
  // A load falls back to a copy in localStorage.
  backend.deleteSync(key);
  notifyLibraryChanged();
  const { taken, index } = gone.value;
  return ok({ library: inListOf(library, index), copy: { ...taken, entry } });
}

/**
 * Puts a deleted layout back under its own id, with its history. A later copy
 * that is there already, from another tab or device, stays as it is. A copy that
 * is not later is a pull from before the server got the delete, which will take
 * it again, so the restore goes over it.
 */
export async function restoreLayout(
  { entry, ...taken }: LayoutCopy,
  library: LayoutLibrary,
  deletedAt = 0
): Promise<Result<LayoutLibrary, StorageError | LayoutLibraryLimitError>> {
  const used: HeldShares = new Map();
  let shown = library;
  const written = await tryCatchAsync(
    () =>
      putBackLayoutAndIndex(getLayoutStorageKey(entry.id), taken, (read, unlisted) => {
        const stored = read && withHeldShares(read, used);
        const current = withStoredFolders(library, stored);
        const entries = otherEntries(withUnlisted(library, unlisted), stored, entry.id);
        const held = stored?.entries.find((one) => one.id === entry.id);
        if (held !== undefined && held.modifiedAt > entry.modifiedAt) {
          shown = { ...current, entries: [...entries, held] };
          return 'held';
        }
        if (entries.length >= CONSTRAINTS.LAYOUTS_MAX) return null;
        const now = Math.max(Date.now(), deletedAt);
        const restored = {
          ...liftFromDeletedFolders(entry, library, current),
          modifiedAt: stampForRestore(entry.modifiedAt, now),
        };
        return { ...current, entries: [...entries, restored] };
      }),
    (error) => classifyStorageError(error, 'indexedDB')
  );
  if (isErr(written)) return written;
  if (written.value === null) {
    return err(layoutLibraryLimit(CONSTRAINTS.LAYOUTS_MAX, CONSTRAINTS.LAYOUTS_MAX));
  }
  if (written.value === 'held') return ok(inListOf(library, shown));
  releaseShares(used);
  notifyLibraryChanged();
  return ok(inListOf(library, written.value));
}
