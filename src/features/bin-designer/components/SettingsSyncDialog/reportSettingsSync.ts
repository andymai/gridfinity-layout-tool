import { useToastStore } from '@/core/store/toast';
import type { TFunction } from '@/i18n';
import { SYNC_SETTINGS } from '@/features/bin-designer/utils/settingsSync';
import type { SyncResult } from '@/features/bin-designer/utils/settingsSync';
import { undoSettingsSync } from '@/features/bin-designer/utils/settingsSyncWrite';
import type {
  SyncWriteOutcome,
  SyncedDesign,
} from '@/features/bin-designer/utils/settingsSyncWrite';

const UNDO_MS = 12_000;
const READ_MS = 8_000;
const LABEL_KEY = new Map<string, string>(SYNC_SETTINGS.map((def) => [def.id, def.labelKey]));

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

/** The skips that the write found and the preview did not show: the design changed in between. */
function lateSkips(
  outcome: SyncWriteOutcome,
  shown: ReadonlyMap<string, Pick<SyncResult, 'skipped'>>,
  t: TFunction
): string[] {
  return outcome.skipped.flatMap(({ id, name, settings }) => {
    const seen = shown.get(id)?.skipped ?? [];
    const late = settings.filter(({ setting }) => !seen.some((old) => old.setting === setting));
    if (late.length === 0) return [];
    const skips = late.map(({ setting, reason }) =>
      t('binDesigner.settingsSync.skips', { setting: t(LABEL_KEY.get(setting) ?? setting), reason })
    );
    return [t('binDesigner.settingsSync.lateSkips', { name, skips: skips.join('; ') })];
  });
}

export function reportSettingsSync(
  outcome: SyncWriteOutcome,
  shown: ReadonlyMap<string, Pick<SyncResult, 'skipped'>>,
  t: TFunction
): void {
  const { synced, failed, evicted } = outcome;
  const { addToast } = useToastStore.getState();
  const late = lateSkips(outcome, shown, t);
  // One notice for the problems, so the queue of three keeps the Undo that comes after it.
  const problems = [
    ...(failed.length > 0
      ? [t('binDesigner.settingsSync.failed', { names: failed.join(', ') })]
      : []),
    ...late,
  ];
  if (problems.length > 0) {
    addToast({
      message: problems.join('\n'),
      type: failed.length > 0 ? 'error' : 'info',
      duration: READ_MS,
    });
  } else if (synced.length === 0) {
    addToast({ message: t('binDesigner.settingsSync.nothing'), type: 'info', duration: READ_MS });
  }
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
