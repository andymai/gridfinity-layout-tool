import { err, isErr, isOk, ok, OK, storageNotSaved } from '@/core/result';
import type { Result, StorageError } from '@/core/result';
import { useToastStore } from '@/core/store/toast';
import { designId } from '@/core/types';
import type { DesignId } from '@/core/types';
import {
  designItem,
  holdUnsavedEdit,
  inDesignOrder,
  isStoredOrGone,
  settleDesignSaves,
  takeUnsavedEditOf,
  trackDesignWrite,
} from '@/features/bin-designer/hooks/designSaveGate';
import type { HeldEdit } from '@/features/bin-designer/hooks/designSaveGate';
import { announceSavedDesign } from '@/features/bin-designer/storage/announceDesign';
import { loadDesign, updateDesignParams } from '@/features/bin-designer/storage/DesignerStorage';
import { noteStoredBase } from '@/features/bin-designer/storage/storedBase';
import { useDesignerStore } from '@/features/bin-designer/store/designer';
import { DEFAULT_EXPORT_FILE_NAME_CONFIG } from '@/features/bin-designer/utils/fileNaming';
import { getStaticTranslation } from '@/i18n';
import { sameJson } from '@/shared/utils/stableJson';

async function storeUnlessNewer(
  id: DesignId,
  held: HeldEdit
): ReturnType<typeof updateDesignParams> {
  const whenHeld = await held.storedWhenHeld;
  const before = isOk(whenHeld) ? whenHeld : await loadDesign(id);
  if (isErr(before)) return before;
  if (isErr(whenHeld) && before.value.updatedAt > held.heldAt) {
    return ok({ ...before.value, isOvertaken: true });
  }
  const configBefore = before.value.exportFileNameConfig ?? DEFAULT_EXPORT_FILE_NAME_CONFIG;
  const config = sameJson(held.config, configBefore) ? undefined : held.config;
  return updateDesignParams(id, held.params, undefined, config, before.value);
}

async function storeEditOfClosedDesigner(): Promise<Result<unknown, StorageError>> {
  const { currentDesignId, params, exportFileNameConfig } = useDesignerStore.getState();
  const held = currentDesignId ? takeUnsavedEditOf(currentDesignId) : null;
  if (held === null || held.params !== params || held.config !== exportFileNameConfig) return OK;
  const id = designId(held.designId);
  const write = inDesignOrder(designItem(id), () => storeUnlessNewer(id, held));
  trackDesignWrite(write.then(isStoredOrGone), designItem(id));
  const result = await write;
  if (isOk(result)) {
    const editor = useDesignerStore.getState();
    const { isOvertaken, ...stored } = result.value;
    if (isOvertaken) {
      if (editor.currentDesignId === id && editor.params === held.params) editor.loadDesign(stored);
      return OK;
    }
    noteStoredBase(stored);
    const { name, renamedFrom } = stored;
    if (editor.currentDesignId === id && editor.designName === renamedFrom) {
      editor.setDesignName(name);
    }
    announceSavedDesign(stored);
  }
  if (isStoredOrGone(result)) return OK;
  holdUnsavedEdit(held);
  return result;
}

export async function storeOpenDesign(): Promise<Result<undefined, StorageError>> {
  if ((await settleDesignSaves()) && isOk(await storeEditOfClosedDesigner())) return OK;
  useToastStore.getState().addToast(getStaticTranslation('header.saveFailed'), 'error', 4000);
  return err(storageNotSaved());
}
