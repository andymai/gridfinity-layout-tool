import { useLayoutStore } from '@/core/store/layout';
import { isErr } from '@/core/result';
import type { Result, StorageError } from '@/core/result';
import type { BaseplateDesignId } from '@/core/types';
import type { Mutations } from '@/shared/contexts';
import {
  deleteDesign,
  loadDesign,
  saveDesign,
  setActiveDesignId,
} from '@/features/baseplate/storage/BaseplateStorage';
import { upsertRegistryEntry } from '@/features/baseplate/store/baseplateRegistry';
import type { SavedBaseplateDesign } from '@/features/baseplate/types/library';
import { ownedCopyName } from './designOwnership';
import { findDesignUsers, ownedCopyTarget } from './designUsers';
import { claimSelection } from './selectionClaim';

/**
 * Makes the open layout use a saved baseplate. A newer selection or another
 * layout ends it with no write and still resolves `ok`, so a caller that
 * reports the outcome reads the layout's own link. `stays` ends it in the same
 * way, for a caller that showed what the choice does to the layout.
 */
export async function selectBaseplate(
  id: BaseplateDesignId,
  mutations: Pick<Mutations, 'setActiveBaseplate'>,
  stays: () => boolean = () => true
): Promise<Result<SavedBaseplateDesign, StorageError>> {
  // Materialize the design's params into the layout via the CQRS command,
  // which sets both `activeBaseplateId` and `baseplateParams` and captures
  // the previous state for undo. Synced fields resolve live downstream in
  // `buildFullParams`, so the design still adapts to this layout's drawer.
  const { activeLayoutId } = useLayoutStore.getState();
  const claimed = claimSelection();
  const superseded = (): boolean => claimed() || !stays();
  const result = await loadDesign(id);
  if (superseded()) return result;
  if (isErr(result)) {
    return result;
  }
  // A design another layout uses is copied rather than shared, so this
  // layout's later edits never reach the other's plate. A layout without
  // an id links it; the split on load copies it once the layout has one.
  const usedElsewhere =
    activeLayoutId !== null && (await findDesignUsers(id)).some((u) => u.id !== activeLayoutId);
  if (superseded()) return result;
  if (!usedElsewhere) {
    mutations.setActiveBaseplate(id, result.value.params);
    setActiveDesignId(id);
    return result;
  }
  const copyId = await ownedCopyTarget(activeLayoutId, id);
  const isNew = copyId === undefined || isErr(await loadDesign(copyId));
  if (superseded()) return result;
  const copy = await saveDesign({
    ...(copyId !== undefined ? { id: copyId } : {}),
    name: ownedCopyName(result.value.name, useLayoutStore.getState().layout.name),
    params: result.value.params,
    thumbnail: result.value.thumbnail,
  });
  if (superseded() || isErr(copy)) return copy;
  const listed = upsertRegistryEntry({
    id: copy.value.id,
    name: copy.value.name,
    updatedAt: copy.value.updatedAt,
  });
  if (isErr(listed)) {
    // No list shows a baseplate that the registry lacks, so a new copy goes too.
    if (isNew) await deleteDesign(copy.value.id);
    return listed;
  }
  mutations.setActiveBaseplate(copy.value.id, copy.value.params);
  setActiveDesignId(copy.value.id);
  return copy;
}
