import { CONSTRAINTS } from '@/core/constants';
import {
  err,
  isErr,
  layoutLibraryLimit,
  ok,
  storageNotFound,
  storageUnavailable,
} from '@/core/result';
import type { LayoutLibraryLimitError, Result, StorageError } from '@/core/result';
import type { CompressedSnapshot, Layout, LayoutEntry, LayoutLibrary } from '@/core/types';
import { stampForRestore } from '@/shared/utils/editStamp';
import { saveLibraryOverStored } from './LayoutManager';
import { loadLayoutResult, saveLayoutAsync } from './LayoutService';
import { getSnapshotsByLayoutId, saveSnapshot } from './backends/indexedDB';

/** All that a delete of a layout removes from this device. */
export interface LayoutCopy {
  readonly entry: LayoutEntry;
  readonly layout: Layout;
  readonly snapshots: readonly CompressedSnapshot[];
}

export async function copyLayoutToRestore(
  id: string,
  library: LayoutLibrary
): Promise<Result<LayoutCopy, StorageError>> {
  const entry = library.entries.find((one) => one.id === id);
  if (!entry) return err(storageNotFound(id));
  const layout = await loadLayoutResult(id);
  if (isErr(layout)) return layout;
  try {
    return ok({ entry, layout: layout.value, snapshots: await getSnapshotsByLayoutId(id) });
  } catch (e) {
    return err(storageUnavailable('indexedDB', e));
  }
}

/**
 * Puts a deleted layout back under its own id, with its history. A layout that
 * is back already, from another tab or device, stays as it is.
 */
export async function restoreLayout(
  { entry, layout, snapshots }: LayoutCopy,
  library: LayoutLibrary
): Promise<Result<LayoutLibrary, StorageError | LayoutLibraryLimitError>> {
  if (library.entries.some((one) => one.id === entry.id)) return ok(library);
  if (library.entries.length >= CONSTRAINTS.LAYOUTS_MAX) {
    return err(layoutLibraryLimit(library.entries.length, CONSTRAINTS.LAYOUTS_MAX));
  }
  const saved = await saveLayoutAsync(entry.id, layout);
  if (isErr(saved)) return saved;
  const written = await saveLibraryOverStored({
    ...library,
    entries: [...library.entries, { ...entry, modifiedAt: stampForRestore() }],
  });
  if (isErr(written)) return written;
  try {
    for (const snapshot of snapshots) await saveSnapshot(snapshot);
  } catch {
    // The layout is back; its history is the lesser loss, and a failure here would hide that.
  }
  return written;
}
