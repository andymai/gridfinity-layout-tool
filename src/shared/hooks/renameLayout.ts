import { queueLibraryWrite, useLibraryStore } from '@/core/store';
import { useLayoutStore } from '@/core/store/layout';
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
    const open = id === useLayoutStore.getState().activeLayoutId;
    const result =
      !open && library.entries.some((entry) => entry.id === id)
        ? await renameStoredLayout(id, name, library)
        : renameLayoutEntry(id, name, library);
    if (!isOk(result)) return result;
    useLibraryStore.getState().setLibrary(result.value);
    if (open) mutations.setName(name);
    trackLayoutAction('renamed');
    return ok(true);
  });
}
