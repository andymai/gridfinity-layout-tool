import type { BrowserCall, PreparedCall } from '@/agent/client/session';
import type { OpenCopySettingsData } from '@/agent/contract/openCopySettings';
import { openedCopy, prepareCopySettings } from '@/agent/reader/openCopySettings';
import type { CopySettingsFacts } from '@/agent/reader/openCopySettings';
import { useSettingsStore } from '@/core/store/settings';
import { copySettingsDataOf } from '@/features/ask-ai/utils/copySettingsCalls';
import type { CopySettingsCallData } from '@/features/ask-ai/utils/copySettingsCalls';
import { useDesignerStore } from '@/features/bin-designer';
import {
  UNSAVED_ID,
  readSyncBins,
} from '@/features/bin-designer/components/SettingsSyncDialog/useSyncBins';
import { isDesignPreviewActive } from '@/features/bin-designer/store/designPreview';
import { SYNC_SETTINGS, settingsSync } from '@/features/bin-designer/utils/settingsSync';
import type { SyncSettingId } from '@/features/bin-designer/utils/settingsSync';
import { getStaticTranslation } from '@/i18n';

const CHANGED =
  'Nothing opened: the designs changed after the card showed, so the Copy settings window would differ from the card. Call open_copy_settings again.';

const inPanelOrder = (ids: readonly string[]): SyncSettingId[] =>
  SYNC_SETTINGS.flatMap(({ id }) => (ids.includes(id) ? [id] : []));

export async function copySettingsFacts(): Promise<CopySettingsFacts | null> {
  const read = await readSyncBins();
  if (read === null) return null;
  const byId = new Map(read.bins.map((bin) => [bin.id, bin]));
  const { nozzleSizeMm } = useSettingsStore.getState().settings.printSettings;
  return {
    bins: new Map(
      read.bins.map((bin) => [
        bin.id,
        {
          name: bin.name,
          saved: bin.saved !== undefined,
          ...(bin.parent && { parentId: bin.parent.id }),
        },
      ])
    ),
    openId: read.openId,
    previewActive: isDesignPreviewActive(),
    plan: (fromId, toIds, settings) => {
      const source = byId.get(fromId);
      if (source === undefined) return { settings: [], designs: 0, skips: 0 };
      const sync = settingsSync(source.params, { t: getStaticTranslation, nozzleSizeMm });
      const ticked = inPanelOrder(settings ?? sync.startsTicked);
      const results = toIds.flatMap((id) => {
        const bin = byId.get(id);
        return bin === undefined ? [] : [sync.apply(bin.params, ticked)];
      });
      return {
        settings: ticked,
        designs: results.filter((result) => result.changed.length > 0).length,
        skips: results.filter((result) => result.skipped.length > 0).length,
      };
    },
  };
}

export async function prepareCopySettingsCall(call: BrowserCall): Promise<PreparedCall> {
  const facts = await copySettingsFacts();
  const { designSession } = useDesignerStore.getState();
  const prepared = prepareCopySettings(facts, call.input);
  if (prepared.kind === 'refused') {
    return {
      id: call.id,
      kind: 'change',
      title: '',
      preview: null,
      data: null,
      unavailable: false,
      settled: prepared.data,
    };
  }
  const labels = prepared.copy.settings.map(
    (id) => SYNC_SETTINGS.find((setting) => setting.id === id)?.labelKey ?? id
  );
  const data: CopySettingsCallData = {
    tool: 'copySettings',
    input: call.input,
    copy: prepared.copy,
    session: prepared.copy.fromId === UNSAVED_ID ? designSession : null,
    labels,
  };
  return { id: call.id, kind: 'change', title: '', preview: null, data, unavailable: false };
}

export async function applyCopySettingsCall(
  call: PreparedCall,
  signal?: AbortSignal
): Promise<OpenCopySettingsData> {
  const data = copySettingsDataOf(call);
  if (data === null || data.copy === null) return { outcome: 'refused', reason: CHANGED };
  const facts = await copySettingsFacts();
  // From here to the store's setter nothing waits, so a Stop before this line opens nothing.
  signal?.throwIfAborted();
  if (data.session !== null && useDesignerStore.getState().designSession !== data.session) {
    return { outcome: 'refused', reason: CHANGED };
  }
  const prepared = prepareCopySettings(facts, data.input);
  if (prepared.kind === 'refused') return prepared.data;
  const { copy } = prepared;
  if (JSON.stringify(copy) !== JSON.stringify(data.copy)) {
    return { outcome: 'refused', reason: CHANGED };
  }
  useDesignerStore
    .getState()
    .openSettingsSync(copy.toIds, { sourceId: copy.fromId, ticked: copy.settings });
  return openedCopy(copy);
}
