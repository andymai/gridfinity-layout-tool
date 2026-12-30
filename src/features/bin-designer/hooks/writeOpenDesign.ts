import { isErr, OK } from '@/core/result';
import type { Result, StorageError, Unit } from '@/core/result';
import { useToastStore } from '@/core/store/toast';
import type { DesignId } from '@/core/types';
import { designItem, inDesignOrder } from '@/features/bin-designer/hooks/designSaveGate';
import { updateDesignParams } from '@/features/bin-designer/storage/DesignerStorage';
import { createDesignVersion } from '@/features/bin-designer/storage/DesignVersionService';
import { noteStoredBase, storedBaseOf } from '@/features/bin-designer/storage/storedBase';
import type { BinParams, ExportFileNameConfig, SavedDesign } from '@/features/bin-designer/types';
import { migrateStoredParams } from '@/features/bin-designer/utils/storedParams';
import { getStaticTranslation } from '@/i18n';
import { sameJson } from '@/shared/utils/stableJson';

async function keepAsVersion(theirs: SavedDesign): Promise<Result<Unit, StorageError>> {
  const { id, name, params, thumbnail } = theirs;
  const version = getStaticTranslation('layoutConflict.snapshotLabel');
  const kept = await createDesignVersion(id, version, { name, params }, thumbnail, 'pre-restore');
  if (isErr(kept)) return kept;
  const { addToast } = useToastStore.getState();
  addToast({
    message: getStaticTranslation('binDesigner.versions.changedElsewhere', { name, version }),
    type: 'info',
    duration: 0,
    key: `design-changed-elsewhere:${id}`,
  });
  for (const { name: dropped, origin } of kept.value.evicted) {
    const key =
      origin === 'pre-restore'
        ? 'binDesigner.versions.evictedAutomatic'
        : 'binDesigner.versions.evicted';
    addToast(getStaticTranslation(key, { name: dropped }), 'info');
  }
  return OK;
}

async function writeOverBase(
  id: DesignId,
  params: BinParams,
  thumbnail: string | null | undefined,
  config: ExportFileNameConfig
): ReturnType<typeof updateDesignParams> {
  for (;;) {
    const base = storedBaseOf(id);
    const written = await updateDesignParams(id, params, thumbnail, config, base);
    if (isErr(written)) return written;
    const { isOvertaken, ...stored } = written.value;
    if (isOvertaken && !sameJson(stored.params, migrateStoredParams(params))) {
      const kept = await keepAsVersion(stored);
      if (isErr(kept)) return kept;
    }
    const shownConfig = isOvertaken ? base?.exportFileNameConfig : config;
    noteStoredBase({ ...stored, exportFileNameConfig: shownConfig });
    if (!isOvertaken) return written;
  }
}

export function writeOpenDesign(
  id: DesignId,
  params: BinParams,
  thumbnail: string | null | undefined,
  config: ExportFileNameConfig
): ReturnType<typeof updateDesignParams> {
  if (!storedBaseOf(id)) return updateDesignParams(id, params, thumbnail, config);
  return inDesignOrder(designItem(id), () => writeOverBase(id, params, thumbnail, config));
}
