import { CONSTRAINTS } from '@/core/constants';
import { err, isErr, layoutLibraryLimit, ok, tryCatchAsync } from '@/core/result';
import type { LayoutLibraryLimitError, Result, StorageError } from '@/core/result';
import type { LayoutEntry, LayoutLibrary } from '@/core/types';
import { stampForRestore } from '@/shared/utils/editStamp';
import * as backend from './backend';
import { putBackLayoutAndIndex, takeLayoutAndIndex } from './backends/indexedDB';
import type { StoredLayout } from './backends/indexedDB';
import { classifyStorageError } from './errorUtils';
import { withStoredEntries } from './LayoutManager';
import { getLayoutStorageKey } from './LayoutService';
import { notifyLibraryChanged } from './librarySync';

/** All that a delete of a layout removes from this device. */
export interface LayoutCopy extends StoredLayout {
  readonly entry: LayoutEntry;
}

const without = (library: LayoutLibrary, id: string): LayoutLibrary => ({
  ...library,
  entries: library.entries.filter((entry) => entry.id !== id),
});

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
  let entry: LayoutEntry | undefined;
  const gone = await tryCatchAsync(
    () =>
      takeLayoutAndIndex(key, id, (stored) => {
        entry = stored?.entries.find((one) => one.id === id);
        if (stored === null || entry === undefined || !stays(entry)) return null;
        const next = withStoredEntries(without(library, id), without(stored, id));
        return next.entries.length === 0 ? null : next;
      }),
    (error) => classifyStorageError(error, 'indexedDB')
  );
  if (isErr(gone)) return gone;
  if (gone.value === null || entry === undefined) return ok(null);
  // A load falls back to the copy that an older version of the app left here.
  backend.deleteSync(key);
  notifyLibraryChanged();
  const { taken, index } = gone.value;
  return ok({ library: index, copy: { ...taken, entry } });
}

/**
 * Puts a deleted layout back under its own id, with its history. A later copy
 * that is there already, from another tab or device, stays as it is. A copy that
 * is not later is a pull from before the server got the delete, which will take
 * it again, so the restore goes over it.
 */
export async function restoreLayout(
  { entry, ...taken }: LayoutCopy,
  library: LayoutLibrary
): Promise<Result<LayoutLibrary, StorageError | LayoutLibraryLimitError>> {
  const found = { library, back: false };
  const written = await tryCatchAsync(
    () =>
      putBackLayoutAndIndex(getLayoutStorageKey(entry.id), taken, (stored) => {
        const merged = withStoredEntries(library, stored);
        found.library = merged;
        found.back =
          stored?.entries.some((one) => one.id === entry.id && one.modifiedAt > entry.modifiedAt) ??
          false;
        if (found.back || without(merged, entry.id).entries.length >= CONSTRAINTS.LAYOUTS_MAX)
          return null;
        const restored = { ...entry, modifiedAt: stampForRestore(entry.modifiedAt) };
        return { ...merged, entries: [...without(merged, entry.id).entries, restored] };
      }),
    (error) => classifyStorageError(error, 'indexedDB')
  );
  if (isErr(written)) return written;
  if (written.value !== null) {
    notifyLibraryChanged();
    return ok(written.value);
  }
  return found.back
    ? ok(found.library)
    : err(layoutLibraryLimit(found.library.entries.length, CONSTRAINTS.LAYOUTS_MAX));
}
