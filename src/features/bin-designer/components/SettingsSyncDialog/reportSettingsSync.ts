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
  if (failed.length > 0) {
    addToast({
      message: t('binDesigner.settingsSync.failed', { names: failed.join(', ') }),
      type: 'error',
      duration: READ_MS,
    });
  }
  // One notice for all, so the queue of three keeps the Undo that comes after it.
  if (evicted.length > 0) {
    const [first] = evicted;
    const one =
      first.origin === 'pre-restore'
        ? 'binDesigner.versions.evictedAutomatic'
        : 'binDesigner.versions.evicted';
    addToast({
      message:
        evicted.length > 1
          ? t('binDesigner.settingsSync.evicted', { count: evicted.length })
          : t(one, { name: first.name }),
      type: 'info',
      duration: READ_MS,
    });
  }
  if (synced.length > 0) {
    addToast({
      message: t('binDesigner.settingsSync.copied', { count: synced.length }),
      type: 'success',
      duration: UNDO_MS,
      action: { label: t('common.undo'), onClick: () => undo(synced, t) },
    });
  }
}
