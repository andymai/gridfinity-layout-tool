import { queueLibraryWrite, useLibraryStore } from '@/core/store';
import { useLayoutStore } from '@/core/store/layout';
import { renameLayoutEntry } from '@/core/storage';
import { OK, isOk } from '@/core/result';
import type { Result, StorageError, Unit } from '@/core/result';
import type { LayoutId } from '@/core/types';
import { trackLayoutAction } from '@/shared/analytics/posthog';
import type { Mutations } from '@/shared/contexts';

export function renameLibraryLayout(
  id: LayoutId,
  name: string,
  mutations: Pick<Mutations, 'setName'>
): Promise<Result<Unit, StorageError>> {
  return queueLibraryWrite((library) => {
    const result = renameLayoutEntry(id, name, library);
    if (!isOk(result)) return result;
    useLibraryStore.getState().setLibrary(result.value);
    if (id === useLayoutStore.getState().activeLayoutId) mutations.setName(name);
    trackLayoutAction('renamed');
    return OK;
  });
}
