import { useCallback, useEffect, useRef, useState } from 'react';
import { useSettingsStore, useToastStore } from '@/core/store';
import { useTranslation } from '@/i18n';
import { captureException, trackToolConverted } from '@/shared/analytics/posthog';
import { recordExport } from '@/shared/components/ExportDialog';
import { deliverExport } from '@/shared/exportDestination/deliverExport';
import { primeExportFolder } from '@/shared/exportDestination/exportFolder';
import { workerPoolManager } from '@/shared/generation/bridge';
import { TooManyColorsError } from '@/shared/generation/export';
import type { BatchExportSettings } from './exportBatchJob';
import { runBatchExport } from './runBatchExport';
import type { BatchExportRequest, BatchExportResult, BatchProgress } from './runBatchExport';

export type BatchRequest = Pick<BatchExportRequest, 'jobs' | 'baseName'> &
  Pick<BatchExportSettings, 'format' | 'output' | 'printBed'>;

interface UseBatchExportReturn {
  /** Null while no export runs. */
  readonly progress: BatchProgress | null;
  /** Builds and delivers the file. Null when the user cancelled, or after an error that it showed. */
  readonly start: (request: BatchRequest) => Promise<BatchExportResult | null>;
  readonly cancel: () => void;
}

/**
 * A cancelled run stops only after the models that its workers are building. A
 * request to a busy worker takes the place of the one before it, so the next
 * run waits for that.
 */
let lastRun: Promise<unknown> = Promise.resolve();

const asError = (error: unknown): Error =>
  error instanceof Error ? error : new Error(String(error));

async function onSharedPool(request: Omit<BatchExportRequest, 'pool'>): Promise<BatchExportResult> {
  const pool = await workerPoolManager.acquire();
  try {
    return await runBatchExport({ ...request, pool });
  } finally {
    workerPoolManager.release();
  }
}

export function useBatchExport(): UseBatchExportReturn {
  const t = useTranslation();
  const [progress, setProgress] = useState<BatchProgress | null>(null);
  const running = useRef<AbortController | null>(null);

  const cancel = useCallback(() => {
    running.current?.abort();
    running.current = null;
    setProgress(null);
  }, []);
  useEffect(() => () => running.current?.abort(), []);

  const start = useCallback(
    async ({ jobs, baseName, format, output, printBed }: BatchRequest) => {
      primeExportFolder();
      const { printSettings, extendLipColorAcrossSplits } = useSettingsStore.getState().settings;
      const controller = new AbortController();
      const { signal } = controller;
      running.current = controller;
      setProgress({ done: 0, total: jobs.length, fraction: 0 });

      const run = lastRun.then(() => {
        if (signal.aborted) throw new DOMException('Export cancelled', 'AbortError');
        return onSharedPool({
          jobs,
          baseName,
          signal,
          settings: {
            format,
            output,
            printBed,
            printSettings,
            split: { extendLipColorAcrossCuts: extendLipColorAcrossSplits },
          },
          onProgress: (next) => {
            if (!signal.aborted) setProgress(next);
          },
        });
      });
      lastRun = run.catch(() => undefined);

      try {
        const result = await run;
        if (result.failed.length > 0) {
          captureException(asError(result.failed[0].error), {
            source: 'batch_export',
            export_format: format,
            failed_count: result.failed.length,
            job_count: jobs.length,
          });
        }
        if (result.file) {
          void deliverExport(result.file.blob, result.file.fileName);
          recordExport();
          trackToolConverted('designer', {
            format,
            piece_count: jobs.length - result.failed.length,
          });
        }
        return result;
      } catch (error) {
        if (signal.aborted) return null;
        const { addToast } = useToastStore.getState();
        if (error instanceof TooManyColorsError) {
          addToast(t('binDesigner.batchExport.tooManyColors'), 'error');
          return null;
        }
        captureException(asError(error), { source: 'batch_export', export_format: format });
        addToast(t('binDesigner.batchExport.failed'), 'error');
        return null;
      } finally {
        if (running.current === controller) {
          running.current = null;
          setProgress(null);
        }
      }
    },
    [t]
  );

  return { progress, start, cancel };
}
