import { useEffect, useMemo, useRef, useState } from 'react';
import { useSettingsStore, useToastStore } from '@/core/store';
import { Button, Dialog, ProgressBar, Spinner, cn } from '@/design-system';
import { useTranslation } from '@/i18n';
import type { Translations } from '@/i18n';
import { defaultPoolSize } from '@/shared/generation/bridge';
import type { SavedDesign } from '@/features/bin-designer/types';
import { estimateBatch } from '@/features/bin-designer/batchExport/batchEstimate';
import type { BatchEstimate, BatchOutput } from '@/features/bin-designer/batchExport/batchEstimate';
import { planBatchExport } from '@/features/bin-designer/batchExport/batchPlan';
import type { BatchPlan, BatchSkipReason } from '@/features/bin-designer/batchExport/batchPlan';
import { designEntry } from '@/features/bin-designer/batchExport/designEntries';
import { useBatchExport } from '@/features/bin-designer/batchExport/useBatchExport';
import { useLayoutPrintBed } from '@/features/bin-designer/hooks/useLayoutPrintBed';
import { isBinDesign } from '@/features/bin-designer/utils/designKind';
import { downloadDesigns } from '@/features/bin-designer/utils/downloadDesigns';
import { showsColors } from '@/features/bin-designer/utils/multiColorDesign';
import { BatchDesignList } from './BatchDesignList';
import { BatchExportOptions } from './BatchExportOptions';
import type { BatchFormat } from './BatchExportOptions';
import { useBatchDesigns } from './useBatchDesigns';

const SKIP_KEYS: Readonly<Record<BatchSkipReason | 'json', keyof Translations>> = {
  missing: 'binDesigner.batchExport.skip.missing',
  mesh: 'binDesigner.batchExport.skip.mesh',
  meshPocket: 'binDesigner.batchExport.skip.meshPocket',
  compartments: 'binDesigner.batchExport.skip.compartments',
  feet: 'binDesigner.batchExport.skip.feet',
  height: 'binDesigner.batchExport.skip.height',
  json: 'binDesigner.batchExport.skip.json',
};

interface Outcome {
  readonly done: number;
  readonly total: number;
  readonly failed: ReadonlySet<string>;
}

type Translate = ReturnType<typeof useTranslation>;

function estimateText({ seconds, downloadMb }: BatchEstimate, t: Translate): string {
  const size = Math.max(1, Math.round(downloadMb));
  return seconds < 55
    ? t('binDesigner.batchExport.estimateSeconds', {
        time: Math.max(5, Math.ceil(seconds / 5) * 5),
        size,
      })
    : t('binDesigner.batchExport.estimateMinutes', { time: Math.ceil(seconds / 60), size });
}

interface FormProps {
  readonly designs: readonly SavedDesign[];
  readonly run: ReturnType<typeof useBatchExport>;
  /** Design files are on their way to the browser, which cannot stop them. */
  readonly saving: boolean;
  readonly onSavingChange: (saving: boolean) => void;
  readonly onClose: () => void;
  readonly onExported: () => void;
}

function BatchExportForm({ designs, run, saving, onSavingChange, onClose, onExported }: FormProps) {
  const t = useTranslation();
  const addToast = useToastStore((s) => s.addToast);
  const splitMode = useSettingsStore((s) => s.settings.splitMode);
  const { printBedSize, printBedDepth } = useLayoutPrintBed();
  const colored = useMemo(
    () => designs.some((design) => isBinDesign(design) && showsColors(design.params)),
    [designs]
  );
  const [format, setFormat] = useState<BatchFormat>(() =>
    colored ? '3mf' : (designs[0].exportFileNameConfig?.format ?? 'stl')
  );
  const [output, setOutput] = useState<BatchOutput>('files');
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const { progress, start, cancel } = run;
  const busy = progress !== null || saving;
  const shown = useRef(true);
  useEffect(
    () => () => {
      shown.current = false;
    },
    []
  );

  const printBed = useMemo(
    () => ({ widthMm: printBedSize, depthMm: printBedDepth ?? printBedSize }),
    [printBedSize, printBedDepth]
  );
  const plan = useMemo<BatchPlan | null>(
    () =>
      format === 'json'
        ? null
        : planBatchExport(designs.map(designEntry), { format, printBed, splitMode }),
    [designs, format, printBed, splitMode]
  );
  const estimate = useMemo(
    () =>
      plan && format !== 'json'
        ? estimateBatch(plan.jobs, { format, output, workers: defaultPoolSize() })
        : null,
    [plan, format, output]
  );

  const jobs = new Map(plan?.jobs.map((job) => [job.id, job]));
  const skips = new Map(plan?.skipped.map(({ id, reason }) => [id, reason]));
  const rows = designs.map((design) => {
    const reason = plan === null && !isBinDesign(design) ? 'json' : skips.get(design.id);
    let problem: string | undefined;
    if (reason !== undefined) problem = t(SKIP_KEYS[reason]);
    else if (outcome?.failed.has(design.id)) problem = t('binDesigner.batchExport.rowFailed');
    return { design, pieces: jobs.get(design.id)?.split?.totalPieceCount ?? 1, problem };
  });
  const ready = plan ? plan.jobs.length : designs.filter(isBinDesign).length;

  const finish = (done: number, total: number, failed: readonly string[]): void => {
    if (!shown.current) return;
    if (failed.length > 0) {
      setOutcome({ done, total, failed: new Set(failed) });
      return;
    }
    addToast(t('binDesigner.bulk.toastExported', { count: done }), 'success');
    onExported();
  };

  const exportAll = async (): Promise<void> => {
    setOutcome(null);
    if (format === 'json' || plan === null) {
      onSavingChange(true);
      const { saved, failed, meshMissing } = await downloadDesigns(designs).finally(() =>
        onSavingChange(false)
      );
      if (meshMissing) addToast(t('toast.meshFileMissing'), 'error');
      finish(saved, ready, failed);
      return;
    }
    const day = new Date().toISOString().slice(0, 10);
    const result = await start({
      jobs: plan.jobs,
      format,
      output: format === '3mf' ? output : 'files',
      printBed,
      baseName: `gridfinity-designs-${day}`,
    });
    if (result === null) return;
    if (result.oversize.length > 0) {
      addToast(
        t('binDesigner.batchExport.oversize', { names: result.oversize.join(', ') }),
        'info'
      );
    }
    finish(
      ready - result.failed.length,
      ready,
      result.failed.map(({ id }) => id)
    );
  };

  let status = estimate ? estimateText(estimate, t) : '';
  let warns = false;
  if (outcome) {
    status = t('binDesigner.batchExport.outcome', { done: outcome.done, count: outcome.total });
    warns = true;
  } else if (ready === 0) {
    status = t('binDesigner.batchExport.nothing', { format: format.toUpperCase() });
  } else if (estimate?.tooLarge) {
    status = t(
      output === 'project' && format === '3mf'
        ? 'binDesigner.batchExport.tooLargeProject'
        : 'binDesigner.batchExport.tooLarge'
    );
    warns = true;
  }

  return (
    <>
      <div className="flex-shrink-0 border-y border-stroke-subtle px-4 py-3 md:px-[var(--space-2xl)]">
        <BatchExportOptions
          format={format}
          output={output}
          colored={colored}
          disabled={busy}
          onFormatChange={(next) => {
            setFormat(next);
            setOutcome(null);
          }}
          onOutputChange={(next) => {
            setOutput(next);
            setOutcome(null);
          }}
        />
      </div>
      <Dialog.Body padding="none" className="px-4 py-2 md:px-[var(--space-2xl)]">
        <BatchDesignList rows={rows} />
      </Dialog.Body>
      <Dialog.Footer
        bordered
        className="gap-2 px-4 py-3 md:px-[var(--space-2xl)]"
        leading={
          progress ? (
            <div className="flex w-full min-w-24 max-w-48 items-center gap-2.5">
              <ProgressBar
                size="sm"
                value={Math.round(progress.fraction * 100)}
                label={t('binDesigner.exporting')}
              />
              <span className="flex-shrink-0 text-xs tabular-nums text-content-secondary">
                {t('binDesigner.batchExport.progress', {
                  done: progress.done,
                  total: progress.total,
                })}
              </span>
            </div>
          ) : (
            <p
              className={cn('text-xs', warns ? 'text-warning' : 'text-content-secondary')}
              aria-live="polite"
            >
              {status}
            </p>
          )
        }
      >
        <Button
          variant="ghost"
          onClick={progress ? cancel : onClose}
          disabled={saving}
          className="h-8 flex-shrink-0 px-3 py-0"
        >
          {t(outcome ? 'common.close' : 'common.cancel')}
        </Button>
        <Button
          variant="primary"
          onClick={() => void exportAll()}
          disabled={busy || ready === 0 || estimate?.tooLarge === true}
          loading={busy}
          className="h-8 flex-shrink-0 whitespace-nowrap px-3 py-0"
        >
          {t('export.downloadFormat', { format: format.toUpperCase() })}
        </Button>
      </Dialog.Footer>
    </>
  );
}

interface BatchExportDialogProps {
  readonly designIds: readonly string[];
  readonly onClose: () => void;
  /** Called after every design is in the download. */
  readonly onExported: () => void;
}

export function BatchExportDialog({ designIds, onClose, onExported }: BatchExportDialogProps) {
  const t = useTranslation();
  const run = useBatchExport();
  const designs = useBatchDesigns(designIds);
  const [saving, setSaving] = useState(false);
  let notice: string | null = null;
  if (designs === 'unsaved') notice = t('header.saveFailed');
  else if (designs?.length === 0) notice = t('binDesigner.batchExport.skip.missing');
  return (
    <Dialog.Root open onClose={onClose} dismissable={run.progress === null && !saving} size="lg">
      <Dialog.Header
        title={t('binDesigner.batchExport.title', { count: designIds.length })}
        density="compact"
        closeAriaLabel={t('common.closeDialog')}
      />
      {designs === null || designs === 'unsaved' || designs.length === 0 ? (
        <Dialog.Body>
          <div className="flex justify-center py-12 text-sm text-content-tertiary" role="status">
            {notice ?? <Spinner />}
          </div>
        </Dialog.Body>
      ) : (
        <BatchExportForm
          designs={designs}
          run={run}
          saving={saving}
          onSavingChange={setSaving}
          onClose={onClose}
          onExported={onExported}
        />
      )}
    </Dialog.Root>
  );
}
