import { isOk } from '@/core/result';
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

async function storeEditOfClosedDesigner(): Promise<boolean> {
  const { currentDesignId, params, exportFileNameConfig } = useDesignerStore.getState();
  const held = currentDesignId ? takeUnsavedEditOf(currentDesignId) : null;
  if (held === null || held.params !== params || held.config !== exportFileNameConfig) return true;
  const id = designId(held.designId);
  const write = updateDesignParams(id, held.params, undefined, held.config);
  trackDesignWrite(write.then(isStoredOrGone), designItem(id));
  const result = await write;
  if (isOk(result)) announceSavedDesign(result.value);
  if (isStoredOrGone(result)) return true;
  holdUnsavedEdit(held);
  return false;
}

export async function storeOpenDesign(): Promise<boolean> {
  if ((await settleDesignSaves()) && (await storeEditOfClosedDesigner())) return true;
  useToastStore.getState().addToast({
    message: getStaticTranslation('header.saveFailed'),
    type: 'error',
    duration: 4000,
  });
  return false;
}
