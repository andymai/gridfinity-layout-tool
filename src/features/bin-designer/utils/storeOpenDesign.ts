import { err, isOk, OK, storageNotSaved } from '@/core/result';
import type { Result, StorageError } from '@/core/result';
import { useToastStore } from '@/core/store/toast';
import { designId } from '@/core/types';
import {
  designItem,
  holdUnsavedEdit,
  isStoredOrGone,
  settleDesignSaves,
  takeUnsavedEditOf,
  trackDesignWrite,
} from '@/features/bin-designer/hooks/designSaveGate';
import { announceSavedDesign } from '@/features/bin-designer/storage/announceDesign';
import { updateDesignParams } from '@/features/bin-designer/storage/DesignerStorage';
import { useDesignerStore } from '@/features/bin-designer/store/designer';
import { getStaticTranslation } from '@/i18n';

async function storeEditOfClosedDesigner(): Promise<Result<unknown, StorageError>> {
  const { currentDesignId, params, exportFileNameConfig } = useDesignerStore.getState();
  const held = currentDesignId ? takeUnsavedEditOf(currentDesignId) : null;
  if (held === null || held.params !== params || held.config !== exportFileNameConfig) return OK;
  const id = designId(held.designId);
  const write = (async () => {
    const expected = await held.storedWhenHeld;
    return updateDesignParams(id, held.params, undefined, held.config, expected);
  })();
  trackDesignWrite(write.then(isStoredOrGone), designItem(id));
  const result = await write;
  if (isOk(result)) {
    const editor = useDesignerStore.getState();
    const { isOvertaken, ...stored } = result.value;
    if (isOvertaken) {
      if (editor.currentDesignId === id && editor.params === held.params) editor.loadDesign(stored);
      return OK;
    }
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
