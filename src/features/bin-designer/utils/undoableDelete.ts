import { err, isErr, ok, storageNotFound } from '@/core/result';
import type { Result, StorageError } from '@/core/result';
import type { DesignId } from '@/core/types';
import {
  buildDesignerUrl,
  dispatchSyntheticPopstate,
  isDesignerPath,
} from '@/shared/hooks/useDesignerRouting';
import { holdUnsavedEdit, renameOpenDesign, settleDesignSaves } from '../hooks/designSaveGate';
import { deleteDesignToRestore, restoreDesign } from '../storage/deletedDesign';
import { loadDesign, updateVariantOverrides } from '../storage/DesignerStorage';
import { registerDesign, removeRegistryEntry } from '../store/customBinRegistry';
import { useDesignerStore } from '../store/designer';
import type { SavedDesign } from '../types';
import { storeOpenDesign } from './storeOpenDesign';

export type RestoreDesign = () => Promise<Result<SavedDesign, StorageError>>;

/**
 * Deletes a design at once and resolves to the call that brings it back, or to null when
 * {@link deleteDesignToRestore} keeps the design.
 */
export async function deleteWithRestore(
  id: DesignId,
  mayDelete: Parameters<typeof deleteDesignToRestore>[1],
  options?: Parameters<typeof deleteDesignToRestore>[2]
): Promise<Result<RestoreDesign | null, StorageError>> {
  const deleted = await deleteDesignToRestore(id, mayDelete, options);
  if (isErr(deleted)) return deleted;
  const copy = deleted.value;
  if (copy === null) return ok(null);
  removeRegistryEntry(id);
  return ok(async () => {
    const back = await restoreDesign(copy);
    if (isErr(back)) return back;
    const { variantOf, overrides = {} } = back.value;
    if (variantOf !== undefined) {
      const rebuilt = await updateVariantOverrides(id, overrides);
      // With no parent to follow, a variant keeps the params that it has.
      const orphaned =
        isErr(rebuilt) &&
        (rebuilt.error.code === 'STORAGE_NOT_FOUND' || rebuilt.error.code === 'STORAGE_CORRUPTED');
      if (isErr(rebuilt) && !orphaned) return rebuilt;
    }
    const current = await loadDesign(id);
    if (!isErr(current)) registerDesign(current.value);
    return isErr(current) ? back : current;
  });
}

const editor = () => {
  const { params, exportFileNameConfig, itemKind } = useDesignerStore.getState();
  return { params, config: exportFileNameConfig, isBin: itemKind === 'bin' };
};

async function openAgain(
  { id, name }: SavedDesign,
  stored: ReturnType<typeof editor> | null
): Promise<void> {
  const { currentDesignId, designName, history, setSaveStatus } = useDesignerStore.getState();
  if (currentDesignId !== id) {
    const holdsDraft = currentDesignId === null && history.past.length > 0;
    if (!isDesignerPath() || holdsDraft) return;
    window.history.pushState({ designId: id }, '', buildDesignerUrl(id));
    dispatchSyntheticPopstate();
    return;
  }
  // The editor stays on a deleted design, and storage had no place for its edits meanwhile.
  if (designName !== name) await renameOpenDesign(id, designName);
  const { params, config, isBin } = editor();
  if (!isBin || (stored?.params === params && stored.config === config)) return;
  holdUnsavedEdit({ designId: id, params, config });
  if (!isErr(await storeOpenDesign())) setSaveStatus('saved');
}

/**
 * Deletes a design that a person picked, also when it is the open one or has
 * variants, and resolves to its Undo.
 */
export async function deleteDesignWithUndo(
  id: DesignId
): Promise<Result<RestoreDesign, StorageError>> {
  const wasOpen = useDesignerStore.getState().currentDesignId === id;
  // A failure does not stop the delete, which can be how the person makes room.
  const isSettled = !wasOpen || (await settleDesignSaves());
  const stored = isSettled ? editor() : null;
  const deleted = await deleteWithRestore(id, () => true, { evenWithVariants: true });
  if (isErr(deleted)) return deleted;
  const restore = deleted.value;
  if (restore === null) return err(storageNotFound(id));
  return ok(async () => {
    const back = await restore();
    if (isErr(back) || !wasOpen) return back;
    await openAgain(back.value, stored);
    const current = await loadDesign(id);
    return isErr(current) ? back : current;
  });
}
