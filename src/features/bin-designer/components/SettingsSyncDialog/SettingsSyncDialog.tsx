import { useMemo, useState } from 'react';
import { useSettingsStore } from '@/core/store';
import { useToastStore } from '@/core/store/toast';
import { Button, Dialog, Select, Spinner } from '@/design-system';
import { useTranslation } from '@/i18n';
import { useDesignerStore } from '@/features/bin-designer/store/designer';
import { useDesignPreviewActive } from '@/features/bin-designer/store/designPreview';
import { SYNC_SETTINGS, settingsSync } from '@/features/bin-designer/utils/settingsSync';
import type { SyncSettingId } from '@/features/bin-designer/utils/settingsSync';
import type { DesignerUIState } from '@/features/bin-designer/types/uiState';
import { writeSettingsSync } from '@/features/bin-designer/utils/settingsSyncWrite';
import { PaneBar } from './PaneBar';
import { SettingChecklist, TickPresets } from './SettingChecklist';
import { SyncTargetList } from './SyncTargetList';
import { reportSettingsSync } from './reportSettingsSync';
import { useSyncBins } from './useSyncBins';
import type { SyncBin, SyncBins } from './useSyncBins';

type Asked = DesignerUIState['settingsSyncAsked'];

interface FormProps extends SyncBins {
  readonly initialTargets: readonly string[];
  readonly asked: Asked;
  readonly onBusy: (busy: boolean) => void;
  readonly onClose: () => void;
}

/** The open design, unless the reader selected designs with a new, unsaved bin on the screen. */
function firstSource({ bins, openId, initialTargets, asked }: FormProps): SyncBin {
  const chosen = asked === null ? undefined : bins.find((bin) => bin.id === asked.sourceId);
  if (chosen !== undefined) return chosen;
  const open = bins.find((bin) => bin.id === openId);
  const selected = bins.find((bin) => initialTargets.includes(bin.id));
  return (open?.saved === undefined ? (selected ?? open) : open) ?? bins[0];
}

function SettingsSyncForm(props: FormProps) {
  const { bins, initialTargets, onBusy, onClose } = props;
  const t = useTranslation();
  const nozzleSizeMm = useSettingsStore((s) => s.settings.printSettings.nozzleSizeMm);
  const previewActive = useDesignPreviewActive();
  const [source, setSource] = useState<SyncBin>(() => firstSource(props));
  const [selected, setSelected] = useState<ReadonlySet<string>>(() => new Set(initialTargets));
  const [busy, setBusy] = useState(false);

  const sync = useMemo(
    () => settingsSync(source.params, { t, nozzleSizeMm }),
    [source, t, nozzleSizeMm]
  );
  const [ticked, setTicked] = useState<ReadonlySet<SyncSettingId>>(() => {
    const { asked } = props;
    if (asked === null || asked.sourceId !== source.id) return new Set(sync.startsTicked);
    return new Set(SYNC_SETTINGS.flatMap(({ id }) => (asked.ticked.includes(id) ? [id] : [])));
  });

  const targets = useMemo(
    () =>
      bins.filter(
        ({ id, saved, parent }) =>
          selected.has(id) && id !== source.id && saved !== undefined && parent === undefined
      ),
    [bins, selected, source]
  );
  const results = useMemo(
    () => new Map(targets.map((bin) => [bin.id, sync.apply(bin.params, [...ticked])])),
    [targets, sync, ticked]
  );
  const changing = targets.filter((bin) => (results.get(bin.id)?.changed.length ?? 0) > 0);

  const chooseSource = (id: string): void => {
    const next = bins.find((bin) => bin.id === id);
    if (next === undefined || next === source) return;
    setSource(next);
    setTicked(new Set(settingsSync(next.params, { t, nozzleSizeMm }).startsTicked));
  };

  const copy = async (): Promise<void> => {
    setBusy(true);
    onBusy(true);
    const outcome = await writeSettingsSync(
      sync,
      changing.flatMap((bin) => bin.saved ?? []),
      [...ticked],
      t('binDesigner.settingsSync.versionName')
    );
    reportSettingsSync(outcome, results, t);
    onClose();
  };

  return (
    <>
      <Dialog.Split className="border-t border-stroke-subtle max-md:overflow-y-auto">
        <Dialog.Pane className="flex-[3] border-r border-stroke-subtle p-0 max-md:flex-none max-md:overflow-visible max-md:border-r-0">
          <PaneBar>
            <span className="flex-shrink-0 text-xs font-medium text-content-secondary">
              {t('binDesigner.settingsSync.from')}
            </span>
            <div className="min-w-0 max-w-56">
              <Select
                size="sm"
                fullWidth
                value={source.id}
                onValueChange={chooseSource}
                options={bins.map((bin) => ({ id: bin.id, name: bin.name }))}
                aria-label={t('binDesigner.settingsSync.from')}
                className="truncate font-medium"
              />
            </div>
            <div className="ml-auto flex-shrink-0">
              <TickPresets startsTicked={sync.startsTicked} ticked={ticked} onChange={setTicked} />
            </div>
          </PaneBar>
          <SettingChecklist source={source.params} ticked={ticked} onChange={setTicked} />
        </Dialog.Pane>
        <Dialog.Pane className="flex-[2] border-stroke-subtle p-0 max-md:flex-none max-md:border-t max-md:overflow-visible">
          <SyncTargetList
            bins={bins.filter((bin) => bin.saved !== undefined)}
            sourceId={source.id}
            selected={selected}
            results={results}
            onChange={setSelected}
          />
        </Dialog.Pane>
      </Dialog.Split>
      <Dialog.Footer
        bordered
        className="gap-2 px-4 py-3 md:px-[var(--space-2xl)]"
        leading={
          <p className="text-xs text-content-secondary" aria-live="polite">
            {previewActive
              ? t('binDesigner.preview.applyOrDiscardFirst')
              : targets.length === 0
                ? t('binDesigner.settingsSync.pickDesigns')
                : t('binDesigner.settingsSync.keepsVersion')}
          </p>
        }
      >
        <Button variant="ghost" onClick={onClose} disabled={busy} className="h-8 px-3 py-0">
          {t('common.cancel')}
        </Button>
        <Button
          variant="primary"
          onClick={() => void copy()}
          disabled={busy || previewActive || changing.length === 0}
          loading={busy}
          className="h-8 flex-shrink-0 whitespace-nowrap px-3 py-0"
        >
          {t('binDesigner.settingsSync.copyTo', { count: changing.length })}
        </Button>
      </Dialog.Footer>
    </>
  );
}

function OpenSettingsSync({
  initialTargets,
  asked,
  onClose,
}: Pick<FormProps, 'initialTargets' | 'asked' | 'onClose'>) {
  const t = useTranslation();
  const [busy, setBusy] = useState(false);
  const read = useSyncBins(() => {
    useToastStore.getState().addToast({ message: t('header.saveFailed'), type: 'error' });
    onClose();
  });
  // The card checked its source, but another tab can delete it before this read.
  const gone =
    read !== null && asked !== null && !read.bins.some((bin) => bin.id === asked.sourceId);
  return (
    <Dialog.Root
      open
      onClose={onClose}
      dismissable={!busy}
      size="5xl"
      height="fixed"
      fullScreen="mobile"
    >
      <Dialog.Header
        title={t('binDesigner.settingsSync.title')}
        density="compact"
        closeAriaLabel={t('common.closeDialog')}
      />
      {read === null || read.bins.length === 0 || gone ? (
        <Dialog.Body>
          <div className="flex justify-center py-12 text-sm text-content-tertiary">
            {read === null ? (
              <Spinner />
            ) : gone ? (
              t('binDesigner.settingsSync.askedGone')
            ) : (
              t('binDesigner.settingsSync.noOthers')
            )}
          </div>
        </Dialog.Body>
      ) : (
        <SettingsSyncForm
          {...read}
          initialTargets={initialTargets}
          asked={asked}
          onBusy={setBusy}
          onClose={onClose}
        />
      )}
    </Dialog.Root>
  );
}

export function SettingsSyncDialog() {
  const initialTargets = useDesignerStore((s) => s.ui.settingsSyncTargets);
  const asked = useDesignerStore((s) => s.ui.settingsSyncAsked);
  const setTargets = useDesignerStore((s) => s.setSettingsSyncTargets);
  if (initialTargets === null) return null;
  return (
    <OpenSettingsSync
      initialTargets={initialTargets}
      asked={asked}
      onClose={() => setTargets(null)}
    />
  );
}
