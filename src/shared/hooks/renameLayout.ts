import { queueLibraryWrite, useLibraryStore } from '@/core/store';
import { useLayoutStore } from '@/core/store/layout';
import { loadLayoutAsync, renameLayoutEntry, saveLayoutAsync } from '@/core/storage';
import { CONSTRAINTS } from '@/core/constants';
import { OK, isOk } from '@/core/result';
import type { Result, StorageError, Unit } from '@/core/result';
import type { LayoutId } from '@/core/types';
import { trackLayoutAction } from '@/shared/analytics/posthog';
import type { Mutations } from '@/shared/contexts';

async function renameStoredLayout(id: LayoutId, name: string): Promise<Result<Unit, StorageError>> {
  const layout = await loadLayoutAsync(id);
  if (!layout) return OK;
  const saved = await saveLayoutAsync(id, {
    ...layout,
    name: name.slice(0, CONSTRAINTS.NAME_MAX_LENGTH),
  });
  return isOk(saved) ? OK : saved;
}

export function renameLibraryLayout(
  id: LayoutId,
  name: string,
  mutations: Pick<Mutations, 'setName'>
): Promise<Result<Unit, StorageError>> {
  return queueLibraryWrite(async (library) => {
    const open = id === useLayoutStore.getState().activeLayoutId;
    if (!open && library.entries.some((entry) => entry.id === id)) {
      const saved = await renameStoredLayout(id, name);
      if (!isOk(saved)) return saved;
    }
    const result = renameLayoutEntry(id, name, library);
    if (!isOk(result)) return result;
    useLibraryStore.getState().setLibrary(result.value);
    if (open) mutations.setName(name);
    trackLayoutAction('renamed');
    return OK;
  });
}
