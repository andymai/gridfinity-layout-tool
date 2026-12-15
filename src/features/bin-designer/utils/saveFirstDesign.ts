import { isOk } from '@/core/result';
import type { Result, StorageError } from '@/core/result';
import { useLayoutStore } from '@/core/store/layout';
import { useToastStore } from '@/core/store/toast';
import { binId } from '@/core/types';
import type { TFunction } from '@/i18n';
import { saveDesign, setActiveDesignId } from '../storage/DesignerStorage';
import {
  registryEdgeFields,
  registryHeightFields,
  registryKnifeRestFields,
  registryOverhangFields,
  registrySlantFields,
  registrySplitFields,
  upsertRegistryEntry,
} from '../store/customBinRegistry';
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
  const result = await saveDesign({
    name,
    params,
    thumbnail: captureThumbnail(),
    exportFileNameConfig,
  });
  const designer = useDesignerStore.getState();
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
  upsertRegistryEntry({
    id: result.value.id,
    name: result.value.name,
    width: params.width,
    depth: params.depth,
    height: params.height,
    ...registryEdgeFields(params),
    ...registryHeightFields(params),
    ...registryOverhangFields(params),
    ...registrySplitFields(params),
    ...registrySlantFields(params),
    ...registryKnifeRestFields(params),
    updatedAt: result.value.updatedAt,
  });

  if (pendingBinLink) {
    const { updateBin } = useLayoutStore.getState();
    const linked = updateBin(binId(pendingBinLink), { linkedDesignId: result.value.id });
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
