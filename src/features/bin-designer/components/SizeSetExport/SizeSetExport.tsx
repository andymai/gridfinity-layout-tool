import { useMemo, useState } from 'react';
import { useSettingsStore, useToastStore } from '@/core/store';
import { Dialog } from '@/design-system';
import { useTranslation } from '@/i18n';
import type {
  BinParams,
  ExportFileFormat,
  ExportFileNameConfig,
} from '@/features/bin-designer/types';
import { isEffectiveTile } from '@/features/bin-designer/types/base';
import { minHeightUnits } from '@/features/bin-designer/constants';
import { defaultPoolSize } from '@/shared/generation/bridge';
import { hasMeshImprints } from '@/shared/generation/meshAsset';
import { estimateBatch } from '@/features/bin-designer/batchExport/batchEstimate';
import type { BatchOutput } from '@/features/bin-designer/batchExport/batchEstimate';
import { planBatchExport } from '@/features/bin-designer/batchExport/batchPlan';
import { sizeEntries, sizeLabel } from '@/features/bin-designer/batchExport/designEntries';
import { MAX_SIZE_SET, planSizeSet, sizeCount } from '@/features/bin-designer/batchExport/sizeSet';
import type { SizeSet, UnbuiltReason } from '@/features/bin-designer/batchExport/sizeSet';
import type {
  BatchRequest,
  HeldBatch,
  useBatchExport,
} from '@/features/bin-designer/batchExport/useBatchExport';
import {
  BatchExportFooter,
  BatchExportOptions,
  estimateText,
} from '@/features/bin-designer/components/BatchExportDialog';
import { useLayoutPrintBed } from '@/features/bin-designer/hooks/useLayoutPrintBed';
import { sanitizeFileName } from '@/features/bin-designer/utils/fileNaming';
import { ExportNotReadyNotice, type ExportNotReady } from '@/shared/components/ExportDialog';
import { showsColors } from '@/features/bin-designer/utils/multiColorDesign';
import { FootprintGrid } from './FootprintGrid';
import { SizeRangeFields } from './SizeRangeFields';
import type { SizeChoice } from './sizeChoice';

/** Keeps the grid and its plan quick at each keystroke. The estimate stops an export far below it. */
const MAX_NAMED = 5;

const NO_SIZES: SizeSet = {
  widths: [],
  depths: [],
  heights: [],
  footprints: [],
  sizes: [],
  unbuildable: [],
};

const nameSome = (names: readonly string[]): string => {
  const named = names.slice(0, MAX_NAMED).join(', ');
  return names.length > MAX_NAMED ? `${named}…` : named;
};

interface SizeSetExportProps {
  readonly params: BinParams;
  readonly designName: string;
  readonly naming: ExportFileNameConfig;
  readonly choice: SizeChoice;
  readonly run: ReturnType<typeof useBatchExport>;
  /** Null while the sizes can build. */
  readonly notReady: ExportNotReady | null;
  readonly onChoiceChange: (choice: SizeChoice) => void;
  readonly onExported: () => void;
  readonly onClose: () => void;
}

export function SizeSetExport({
  params,
  designName,
  naming,
  choice,
  run: { progress, start, downloadAnyway, cancel },
  notReady,
  onChoiceChange,
  onExported,
  onClose,
}: SizeSetExportProps) {
  const t = useTranslation();
  const addToast = useToastStore((s) => s.addToast);
  const splitMode = useSettingsStore((s) => s.settings.splitMode);
  const nozzleSizeMm = useSettingsStore((s) => s.settings.printSettings.nozzleSizeMm);
  const { printBedSize, printBedDepth } = useLayoutPrintBed();
  const colored = useMemo(() => showsColors(params), [params]);
  const [format, setFormat] = useState<ExportFileFormat>(() =>
    colored ? '3mf' : (naming.format ?? 'stl')
  );
  const [output, setOutput] = useState<BatchOutput>('files');
  const [failed, setFailed] = useState<readonly string[]>([]);
  const [held, setHeld] = useState<(HeldBatch & { readonly params: BinParams }) | null>(null);
  const [designChanged, setDesignChanged] = useState(false);
  if (held !== null && held.params !== params) {
    setHeld(null);
    setFailed([]);
    setDesignChanged(true);
  }

  const { ranges, flipped } = choice;
  const asked = sizeCount(params, ranges);
  const tooMany = asked > MAX_SIZE_SET;
  const set = useMemo(
    () => (tooMany ? NO_SIZES : planSizeSet(params, ranges, flipped, nozzleSizeMm)),
    [params, ranges, flipped, tooMany, nozzleSizeMm]
  );
  const printBed = useMemo(
    () => ({ widthMm: printBedSize, depthMm: printBedDepth ?? printBedSize }),
    [printBedSize, printBedDepth]
  );
  const { jobs } = useMemo(
    () =>
      planBatchExport(sizeEntries(set.sizes, designName, naming), { format, printBed, splitMode }),
    [set, designName, naming, format, printBed, splitMode]
  );
  const estimate = useMemo(
    () => estimateBatch(jobs, { format, output, workers: defaultPoolSize() }),
    [jobs, format, output]
  );
  const cut = jobs.filter(({ split }) => split !== null).length;
  const project = format === '3mf' && output === 'project';

  const forget = (): void => {
    setFailed([]);
    setHeld(null);
    setDesignChanged(false);
  };
  const change = (next: Partial<SizeChoice>): void => {
    forget();
    onChoiceChange({ ...choice, ...next });
  };
  const flip = (key: string): void => {
    const next = new Set(flipped);
    if (!next.delete(key)) next.add(key);
    change({ flipped: next });
  };

  const settle = ({ request, result }: HeldBatch): void => {
    if (result.failed.length > 0) return;
    addToast(t('binDesigner.sizeSet.exported', { count: request.jobs.length }), 'success');
    onExported();
    onClose();
  };

  const exportAll = async (): Promise<void> => {
    forget();
    const name = sanitizeFileName(naming.style === 'custom' ? naming.customName : designName);
    const day = new Date().toISOString().slice(0, 10);
    const request: BatchRequest = {
      jobs,
      format,
      output: project ? 'project' : 'files',
      printBed,
      baseName: `${name || 'gridfinity'}-sizes-${day}`,
    };
    const result = await start(request);
    if (result === null) return;
    setFailed(result.failed.map((job) => job.name));
    if (result.faulty.length > 0) setHeld({ params, request, result });
    else settle({ request, result });
  };
  const offered = notReady ? null : held;

  let status = t('binDesigner.sizeSet.none');
  let warns = false;
  if (notReady === 'waiting') {
    status = t('export.preparing');
  } else if (failed.length > 0) {
    status = t('binDesigner.sizeSet.failed', { count: failed.length, sizes: nameSome(failed) });
    warns = true;
  } else if (tooMany) {
    status = t('binDesigner.sizeSet.tooMany', { total: asked });
    warns = true;
  } else if (format === 'step' && hasMeshImprints(params)) {
    status = t('binDesigner.export.meshImprint.stepDisabled');
    warns = true;
  } else if (estimate.tooLarge) {
    status = t(project ? 'binDesigner.sizeSet.tooLargeProject' : 'binDesigner.sizeSet.tooLarge');
    warns = true;
  } else if (jobs.length > 0) {
    status = estimateText(estimate, t);
  }
  if (designChanged && !notReady) {
    const changed = t('binDesigner.sizeSet.designChanged');
    status = warns || jobs.length === 0 ? `${changed} ${status}` : changed;
    warns = true;
  }

  const unbuilt = (reason: UnbuiltReason): string =>
    nameSome(set.unbuildable.filter((size) => size.reason === reason).map(sizeLabel));
  const [refused, crowded, broken] = [unbuilt('size'), unbuilt('room'), unbuilt('setting')];
  const notes = [
    set.footprints.some(({ turned }) => turned) && t('binDesigner.sizeSet.turned'),
    refused !== '' && t('binDesigner.sizeSet.unbuiltSize', { sizes: refused }),
    crowded !== '' && t('binDesigner.sizeSet.unbuiltRoom', { sizes: crowded }),
    broken !== '' && t('binDesigner.sizeSet.unbuiltSetting', { sizes: broken }),
    cut > 0 && t('binDesigner.sizeSet.cut', { count: cut }),
  ].filter((note) => note !== false);

  return (
    <>
      <Dialog.Body padding="none" className="px-4 py-3 md:px-[var(--space-2xl)]">
        {notReady !== null && notReady !== 'waiting' && <ExportNotReadyNotice {...notReady} />}
        <SizeRangeFields
          ranges={ranges}
          minHeight={minHeightUnits(params.base, params.heightUnitMm)}
          flat={isEffectiveTile(params.base)}
          disabled={progress !== null}
          onChange={(next) => change({ ranges: next })}
        />
        {!tooMany && (
          <div className="mt-4">
            <div className="mb-1.5 flex items-baseline justify-between gap-3">
              <span className="text-xs font-medium text-content-secondary">
                {t('binDesigner.sizeSet.footprints')}
              </span>
              <span className="text-xs font-medium tabular-nums text-content" aria-live="polite">
                {t('print.binCount', { count: set.sizes.length })}
              </span>
            </div>
            <FootprintGrid set={set} disabled={progress !== null} onFlip={flip} />
            {notes.length > 0 && (
              <ul className="mt-2 flex flex-col gap-0.5 text-xs text-content-tertiary">
                {notes.map((note) => (
                  <li key={note}>{note}</li>
                ))}
              </ul>
            )}
          </div>
        )}
      </Dialog.Body>
      <div className="flex-shrink-0 border-t border-stroke-subtle px-4 py-3 md:px-[var(--space-2xl)]">
        <BatchExportOptions
          format={format}
          output={output}
          colored={colored}
          disabled={progress !== null}
          filesLabel={t('binDesigner.sizeSet.outputFiles')}
          printOnly
          onFormatChange={(next) => {
            if (next !== 'json') setFormat(next);
            forget();
          }}
          onOutputChange={(next) => {
            setOutput(next);
            forget();
          }}
        />
      </div>
      <BatchExportFooter
        format={format}
        progress={progress}
        status={status}
        warns={warns}
        ended={failed.length > 0 || offered !== null || designChanged}
        disabled={notReady !== null || jobs.length === 0 || estimate.tooLarge}
        faulty={offered?.result.faulty}
        onDownloadAnyway={() => {
          if (offered === null) return;
          setHeld(null);
          downloadAnyway(offered);
          settle(offered);
        }}
        onCancel={cancel}
        onClose={onClose}
        onExport={() => void exportAll()}
      />
    </>
  );
}
