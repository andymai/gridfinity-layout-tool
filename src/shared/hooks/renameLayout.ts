import { queueLibraryWrite, useLibraryStore, withOpenEntry } from '@/core/store';
import { useLayoutStore } from '@/core/store/layout';
import { setStoredLibrary } from '@/core/store/library';
import {
  loadLayoutAsync,
  loadLibraryAsync,
  renameLayoutEntry,
  saveLayoutWithMetadata,
} from '@/core/storage';
import { CONSTRAINTS } from '@/core/constants';
import { isOk, ok } from '@/core/result';
import type { Result, StorageError } from '@/core/result';
import type { LayoutId, LayoutLibrary } from '@/core/types';
import { trackLayoutAction } from '@/shared/analytics/posthog';
import type { Mutations } from '@/shared/contexts';
import { stampAfter } from '@/shared/utils/editStamp';

const STORED_RENAME_TRIES = 3;

async function renameStoredLayout(
  id: LayoutId,
  name: string,
  library: LayoutLibrary
): Promise<Result<LayoutLibrary, StorageError>> {
  for (let tries = 1; ; tries++) {
    const stored = await loadLibraryAsync();
    const layout = await loadLayoutAsync(id);
    if (!layout) return renameLayoutEntry(id, name, library);
    const saved = await saveLayoutWithMetadata(id, { ...layout, name }, library, {
      skipPreview: true,
      baseModifiedAt: stored?.entries.find((entry) => entry.id === id)?.modifiedAt,
    });
    if (isOk(saved)) return ok(saved.value.library);
    if (saved.error.code !== 'STORAGE_NEWER_COPY' || tries >= STORED_RENAME_TRIES) return saved;
  }
}

/** The open layout's name is the live one: a header edit changes it before autosave writes the entry. */
export function currentLayoutName(
  id: LayoutId,
  library: LayoutLibrary = useLibraryStore.getState().library
): string | null {
  const live = useLayoutStore.getState();
  if (id === live.activeLayoutId) return live.layout.name;
  return library.entries.find((entry) => entry.id === id)?.name ?? null;
}

/**
 * With `from`, the write happens only while the layout still has that name,
 * compared inside the library queue: a hand edit that is queued first is kept,
 * and the result is `false`.
 */
export function renameLibraryLayout(
  id: LayoutId,
  newName: string,
  mutations: Pick<Mutations, 'setName'>,
  from?: string
): Promise<Result<boolean, StorageError>> {
  const name = newName.slice(0, CONSTRAINTS.NAME_MAX_LENGTH);
  return queueLibraryWrite(async (library) => {
    if (from !== undefined && currentLayoutName(id, library) !== from) return ok(false);
    const entry = library.entries.find((candidate) => candidate.id === id);
    const open = id === useLayoutStore.getState().activeLayoutId;
    const modifiedAt = stampAfter(entry?.modifiedAt);
    if (entry && open) {
      // On screen before the write ends. The next save puts the name in the document.
      useLibraryStore.getState().updateEntry(id, { name });
      mutations.setName(name);
    }
    const result =
      entry && !open
        ? await renameStoredLayout(id, name, library)
        : await renameLayoutEntry(id, name, library, modifiedAt);
    if (!isOk(result)) return result;
    // The open layout's entry moves on only with the time of this rename. A time
    // from another tab's save would let the next save here go over that save.
    const moved = result.value.entries.some(
      (stored) => stored.id === id && stored.name === name && stored.modifiedAt === modifiedAt
    );
    setStoredLibrary(
      open && moved ? result.value : withOpenEntry(result.value),
      (changed) => changed === id
    );
    trackLayoutAction('renamed');
    return ok(true);
  });
}
