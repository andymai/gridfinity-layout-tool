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
import { sizeEntries } from '@/features/bin-designer/batchExport/designEntries';
import { planSizeSet, sizeCount } from '@/features/bin-designer/batchExport/sizeSet';
import type { SizeSet } from '@/features/bin-designer/batchExport/sizeSet';
import type { useBatchExport } from '@/features/bin-designer/batchExport/useBatchExport';
import {
  BatchExportFooter,
  BatchExportOptions,
  estimateText,
} from '@/features/bin-designer/components/BatchExportDialog';
import { useLayoutPrintBed } from '@/features/bin-designer/hooks/useLayoutPrintBed';
import { sanitizeFileName } from '@/features/bin-designer/utils/fileNaming';
import { showsColors } from '@/features/bin-designer/utils/multiColorDesign';
import { FootprintGrid } from './FootprintGrid';
import { SizeRangeFields } from './SizeRangeFields';
import type { SizeChoice } from './sizeChoice';

/** Keeps the grid and its plan quick at each keystroke. The estimate stops an export far below it. */
const MAX_SIZES = 5000;
const MAX_NAMED = 5;

const NO_SIZES: SizeSet = {
  widths: [],
  depths: [],
  heights: [],
  footprints: [],
  sizes: [],
  unbuildable: 0,
};

interface SizeSetExportProps {
  readonly params: BinParams;
  readonly designName: string;
  readonly naming: ExportFileNameConfig;
  readonly choice: SizeChoice;
  readonly run: ReturnType<typeof useBatchExport>;
  /** A proposal is on the canvas in place of the design. */
  readonly previewActive: boolean;
  readonly onChoiceChange: (choice: SizeChoice) => void;
  readonly onClose: () => void;
}

/** Exports the open design at every size in a range of widths, depths and heights. */
export function SizeSetExport({
  params,
  designName,
  naming,
  choice,
  run: { progress, start, cancel },
  previewActive,
  onChoiceChange,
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

  const { ranges, flipped } = choice;
  const asked = sizeCount(ranges);
  const tooMany = asked > MAX_SIZES;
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

  const change = (next: Partial<SizeChoice>): void => {
    setFailed([]);
    onChoiceChange({ ...choice, ...next });
  };
  const flip = (key: string): void => {
    const next = new Set(flipped);
    if (!next.delete(key)) next.add(key);
    change({ flipped: next });
  };

  const exportAll = async (): Promise<void> => {
    setFailed([]);
    const name = sanitizeFileName(naming.style === 'custom' ? naming.customName : designName);
    const day = new Date().toISOString().slice(0, 10);
    const result = await start({
      jobs,
      format,
      output: project ? 'project' : 'files',
      printBed,
      baseName: `${name || 'gridfinity'}-sizes-${day}`,
    });
    if (result === null) return;
    if (result.oversize.length > 0) {
      addToast(
        t('binDesigner.batchExport.oversize', { names: result.oversize.join(', ') }),
        'info'
      );
    }
    if (result.failed.length > 0) {
      setFailed(result.failed.map((job) => job.name));
      return;
    }
    addToast(t('binDesigner.sizeSet.exported', { count: jobs.length }), 'success');
    onClose();
  };

  let status = t('binDesigner.sizeSet.none');
  let warns = false;
  if (previewActive) {
    status = t('binDesigner.preview.applyOrDiscardFirst');
    warns = true;
  } else if (failed.length > 0) {
    const named = failed.slice(0, MAX_NAMED).join(', ');
    status = t('binDesigner.sizeSet.failed', {
      count: failed.length,
      sizes: failed.length > MAX_NAMED ? `${named}…` : named,
    });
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

  const notes = [
    set.footprints.some(({ turned }) => turned) && t('binDesigner.sizeSet.turned'),
    set.unbuildable > 0 && t('binDesigner.sizeSet.unbuildable', { count: set.unbuildable }),
    cut > 0 && t('binDesigner.sizeSet.cut', { count: cut }),
  ].filter((note) => note !== false);

  return (
    <>
      <Dialog.Body padding="none" className="px-4 py-3 md:px-[var(--space-2xl)]">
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
            setFailed([]);
          }}
          onOutputChange={(next) => {
            setOutput(next);
            setFailed([]);
          }}
        />
      </div>
      <BatchExportFooter
        format={format}
        progress={progress}
        status={status}
        warns={warns}
        ended={failed.length > 0}
        disabled={previewActive || jobs.length === 0 || estimate.tooLarge}
        onCancel={cancel}
        onClose={onClose}
        onExport={() => void exportAll()}
      />
    </>
  );
}
