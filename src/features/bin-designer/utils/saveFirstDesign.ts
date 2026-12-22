import { commandBus, createCommand } from '@/core/cqrs';
import { isOk } from '@/core/result';
import type { Result, StorageError } from '@/core/result';
import { useToastStore } from '@/core/store/toast';
import { binId } from '@/core/types';
import type { TFunction } from '@/i18n';
import { saveDesign, setActiveDesignId, updateDesignParams } from '../storage/DesignerStorage';
import { registerDesign } from '../store/customBinRegistry';
import { useDesignerStore } from '../store/designer';
import type { SavedDesign } from '../types';
import { captureThumbnail } from './thumbnail';

/**
 * Saves the open bin, which has no record yet, under `name`. A bin opened from
 * a layout bin gets linked to it.
 */
export async function saveFirstDesign(
  name: string,
  t: TFunction
): Promise<Result<SavedDesign, StorageError>> {
  const {
    params,
    exportFileNameConfig,
    pendingBinLink,
    designSession,
    setDesignName,
    setSaveStatus,
  } = useDesignerStore.getState();
  setDesignName(name);
  setSaveStatus('saving');
  let result = await saveDesign({
    name,
    params,
    thumbnail: captureThumbnail(),
    exportFileNameConfig,
  });
  let designer = useDesignerStore.getState();
  // The autosave takes what the editor holds when the id arrives for stored, so
  // an edit made during the save is written before the id is set.
  let written = { params, exportFileNameConfig };
  while (
    isOk(result) &&
    designer.designSession === designSession &&
    (designer.params !== written.params ||
      designer.exportFileNameConfig !== written.exportFileNameConfig)
  ) {
    written = { params: designer.params, exportFileNameConfig: designer.exportFileNameConfig };
    const { id } = result.value;
    const updated = await updateDesignParams(
      id,
      written.params,
      undefined,
      written.exportFileNameConfig
    );
    designer = useDesignerStore.getState();
    if (!isOk(updated)) {
      // The record exists, so the editor takes it: a retry must not save a second one.
      if (designer.designSession === designSession) {
        designer.setCurrentDesignId(id);
        setActiveDesignId(id);
        designer.setSaveStatus('error');
      }
      registerDesign(result.value);
      return updated;
    }
    result = updated;
  }
  // Another design can open while this one saves: the record stays, but the editor is not its.
  const open = designer.designSession === designSession;
  if (!isOk(result)) {
    if (open) designer.setSaveStatus('error');
    return result;
  }
  if (open) {
    designer.setCurrentDesignId(result.value.id);
    setActiveDesignId(result.value.id);
    designer.setSaveStatus('saved');
  }
  registerDesign(result.value);

  if (pendingBinLink) {
    const linked = commandBus.dispatch(
      createCommand('bin.update', {
        id: binId(pendingBinLink),
        updates: { linkedDesignId: result.value.id },
      })
    );
    if (open) designer.clearPendingBinLink();
    if (isOk(linked)) {
      useToastStore.getState().addToast({
        message: t('binDesigner.designCreatedAndLinked'),
        type: 'success',
        duration: 4000,
      });
    }
  }
  return result;
}
