import { useToastStore } from '@/core/store/toast';
import type { TFunction } from '@/i18n';
import { undoSettingsSync } from '@/features/bin-designer/utils/settingsSyncWrite';
import type {
  SyncWriteOutcome,
  SyncedDesign,
} from '@/features/bin-designer/utils/settingsSyncWrite';

const UNDO_MS = 12_000;
const READ_MS = 8_000;

async function undo(synced: readonly SyncedDesign[], t: TFunction): Promise<void> {
  const { undone, kept } = await undoSettingsSync(synced);
  const { addToast } = useToastStore.getState();
  if (undone > 0) {
    addToast({
      message: t('binDesigner.settingsSync.undone', { count: undone }),
      type: 'success',
      duration: 4_000,
    });
  }
  if (kept > 0) {
    addToast({
      message: t('binDesigner.settingsSync.undoKept', { count: kept }),
      type: 'info',
      duration: READ_MS,
    });
  }
}

export function reportSettingsSync(outcome: SyncWriteOutcome, t: TFunction): void {
  const { synced, failed, evicted } = outcome;
  const { addToast } = useToastStore.getState();
  if (synced.length > 0) {
    addToast({
      message: t('binDesigner.settingsSync.copied', { count: synced.length }),
      type: 'success',
      duration: UNDO_MS,
      action: { label: t('common.undo'), onClick: () => undo(synced, t) },
    });
  }
  if (failed.length > 0) {
    addToast({
      message: t('binDesigner.settingsSync.failed', { names: failed.join(', ') }),
      type: 'error',
      duration: READ_MS,
    });
  }
  for (const { name, origin } of evicted) {
    const key =
      origin === 'pre-restore'
        ? 'binDesigner.versions.evictedAutomatic'
        : 'binDesigner.versions.evicted';
    addToast({
      message: t(key, { name }),
      type: 'info',
      duration: READ_MS,
    });
  }
}
