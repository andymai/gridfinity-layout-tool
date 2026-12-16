import { isErr } from '@/core/result';
import { getActiveKernel, isWorkerRefusal } from '@/shared/generation/bridge';
import type { GenerationMetricStage } from '@/shared/generation/generationMetrics';
import { getErrorCode } from '@/shared/utils/errors';
import type { BinParams, ExportFileFormat } from '../types';
import type { LayoutPrintBed } from '../hooks/useLayoutPrintBed';
import { splitBinExport, wholeBinExport } from './binExportJobs';
import type { TryBuild } from './findBuildCause';
import { validateParamsCompartments } from './validation';

export interface FailedExport {
  readonly params: BinParams;
  readonly split: boolean;
  readonly format: ExportFileFormat;
}

// An engine that broke or ran out says nothing about one feature, and each
// trial would pay for it again.
const ENGINE_FAILURES: ReadonlySet<string> = new Set([
  'OUT_OF_MEMORY',
  'KERNEL_CRASHED',
  'TIMEOUT',
]);

export function causeSearchFits(error: unknown): boolean {
  return isWorkerRefusal(error) && !ENGINE_FAILURES.has(getErrorCode(error) ?? '');
}

/**
 * Builds the export that failed, in its format, once: a retry is for an
 * engine that failed, and the search asks about the design.
 */
export function exportTrial(failed: FailedExport, bed: LayoutPrintBed): TryBuild {
  return async (params, signal) => {
    const stopped = (): boolean => signal.aborted;
    if (stopped() || isErr(validateParamsCompartments(params))) {
      return { built: false, failure: null };
    }
    let stage: GenerationMetricStage = failed.split ? 'split' : 'export';
    try {
      if (failed.split) {
        const split = splitBinExport(params, failed.format, bed, { untracked: true });
        await split.piecesOnBridge();
        // A download stops the search, and the companions would claim the
        // combined slot from it.
        if (stopped()) return { built: false, failure: null };
        stage = 'export';
        await split.companions?.();
      } else {
        await wholeBinExport(params, failed.format, bed, { untracked: true })();
      }
      return { built: true };
    } catch (error) {
      if (!isWorkerRefusal(error)) throw error;
      return { built: false, failure: { error, kernel: getActiveKernel(), stage } };
    }
  };
}
