import { commandBus, createCommand } from '@/core/cqrs';
import { isOk } from '@/core/result';
import type { Result, StorageError } from '@/core/result';
import { useToastStore } from '@/core/store/toast';
import { binId } from '@/core/types';
import type { TFunction } from '@/i18n';
import { reloadAfter } from '@/shared/pwa/saveBeforeReload';
import { holdUnsavedEdit } from '../hooks/designSaveGate';
import {
  saveDesign,
  setActiveDesignId,
  updateDesignName,
  updateDesignParams,
} from '../storage/DesignerStorage';
import { noteStoredBase } from '@/features/bin-designer/storage/storedBase';
import { registerDesign } from '../store/customBinRegistry';
import { useDesignerStore } from '../store/designer';
import type { SavedDesign } from '../types';
import { captureThumbnail } from './thumbnail';

type FirstSave = Promise<Result<SavedDesign, StorageError>>;

/** The editor has no id until its first save lands, so a second one would store the bin twice. */
let running: { readonly session: number; save: FirstSave } | null = null;

/**
 * Saves the open bin, which has no record yet, under `name`. A bin opened from
 * a layout bin gets linked to it. A call made while the same bin is being saved
 * waits for that save, and its `name` wins.
 */
export async function saveFirstDesign(name: string, t: TFunction): FirstSave {
  const { designSession, setDesignName } = useDesignerStore.getState();
  if (running?.session === designSession) {
    setDesignName(name);
    // Each rename waits for the one before it, so the last name asked for is stored last.
    running.save = renameAfter(running.save, name);
    reloadAfter(null, running.save.then(isOk));
    return running.save;
  }
  const save = createRecord(name, t);
  const mine = { session: designSession, save };
  running = mine;
  reloadAfter(null, save.then(isOk));
  try {
    return await save;
  } finally {
    if (running === mine) running = null;
  }
}

async function renameAfter(save: FirstSave, name: string): FirstSave {
  const saved = await save;
  if (!isOk(saved) || saved.value.name === name) return saved;
  const renamed = await updateDesignName(saved.value.id, name);
  if (isOk(renamed)) registerDesign(renamed.value);
  return renamed;
}

async function createRecord(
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
  let unwritten: Result<SavedDesign, StorageError> | null = null;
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
      unwritten = updated;
      break;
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
    if (unwritten) {
      // The record exists, so the editor takes it, and the autosave retries the edit.
      holdUnsavedEdit({
        designId: result.value.id,
        params: designer.params,
        config: designer.exportFileNameConfig,
      });
    }
    noteStoredBase(result.value);
    designer.setCurrentDesignId(result.value.id);
    setActiveDesignId(result.value.id);
    designer.setSaveStatus(unwritten ? 'error' : 'saved');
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
  return unwritten ?? result;
}
