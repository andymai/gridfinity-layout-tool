import { queueLibraryWrite, useLibraryStore } from '@/core/store';
import { useLayoutStore } from '@/core/store/layout';
import {
  loadLayoutAsync,
  loadLibraryAsync,
  renameLayoutEntry,
  saveLayoutWithMetadata,
} from '@/core/storage';
import { CONSTRAINTS } from '@/core/constants';
import { OK, isOk, ok } from '@/core/result';
import type { Result, StorageError, Unit } from '@/core/result';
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
    const saved = await saveLayoutWithMetadata(
      id,
      { ...layout, name: name.slice(0, CONSTRAINTS.NAME_MAX_LENGTH) },
      library,
      {
        skipPreview: true,
        baseModifiedAt: stored?.entries.find((entry) => entry.id === id)?.modifiedAt,
      }
    );
    if (isOk(saved)) return ok(saved.value.library);
    if (saved.error.code !== 'STORAGE_NEWER_COPY' || tries >= STORED_RENAME_TRIES) return saved;
  }
}

export function renameLibraryLayout(
  id: LayoutId,
  name: string,
  mutations: Pick<Mutations, 'setName'>
): Promise<Result<Unit, StorageError>> {
  return queueLibraryWrite(async (library) => {
    const open = id === useLayoutStore.getState().activeLayoutId;
    const result =
      !open && library.entries.some((entry) => entry.id === id)
        ? await renameStoredLayout(id, name, library)
        : renameLayoutEntry(id, name, library);
    if (!isOk(result)) return result;
    useLibraryStore.getState().setLibrary(result.value);
    if (open) mutations.setName(name);
    trackLayoutAction('renamed');
    return OK;
  });
}
