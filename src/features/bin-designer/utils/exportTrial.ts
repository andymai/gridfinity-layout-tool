import { isErr } from '@/core/result';
import { getActiveBridge, getActiveKernel, isWorkerRefusal } from '@/shared/generation/bridge';
import type { GenerationMetricStage } from '@/shared/generation/generationMetrics';
import { getErrorCode } from '@/shared/utils/errors';
import type { BinParams, ExportFileFormat } from '../types';
import type { LayoutPrintBed } from '../hooks/useLayoutPrintBed';
import { offersSplit, splitBinExport, wholeBinExport } from './binExportJobs';
import type { TryBuild } from './findBuildCause';
import { withoutTexture } from './stepTexture';
import { validateParamsCompartments } from './validation';
import type { BinExportParts } from '@/features/bin-designer/utils/binExportParts';
import { shouldGenerateLid } from '@/shared/utils/lidCompatibility';

export interface FailedExport {
  readonly params: BinParams;
  readonly split: boolean;
  readonly format: ExportFileFormat;
  readonly parts: BinExportParts;
  /** The export left the texture out, so each trial leaves it out too. */
  readonly smooth?: boolean;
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
 * engine that failed, and the search asks about the design. A candidate that
 * the dialog would export whole, such as one whose slant comes back, builds whole.
 */
export function exportTrial(failed: FailedExport, bed: LayoutPrintBed): TryBuild {
  return async (candidate, signal) => {
    const params = failed.smooth === true ? withoutTexture(candidate) : candidate;
    const stopped = (): boolean => signal.aborted;
    if (
      stopped() ||
      isErr(validateParamsCompartments(params)) ||
      (failed.parts === 'lid' && !shouldGenerateLid(params))
    ) {
      return { built: false, failure: null };
    }
    const split = failed.split && offersSplit(params, bed);
    let stage: GenerationMetricStage = split ? 'split' : 'export';
    try {
      if (split) {
        const job = splitBinExport(params, failed.format, bed, { untracked: true });
        await job.piecesOnBridge();
        // A download stops the search, and the companions would claim the
        // combined slot from it.
        if (stopped()) return { built: false, failure: null };
        stage = 'export';
        await job.companions?.();
      } else {
        await wholeBinExport(params, failed.format, bed, {
          untracked: true,
          parts: failed.parts,
        })();
      }
      return { built: true };
    } catch (error) {
      if (!causeSearchFits(error)) throw error;
      // The labs setting names the next bridge's engine; this bridge ran the trial.
      const kernel = getActiveBridge()?.kernel ?? getActiveKernel();
      return { built: false, failure: { error, kernel, stage } };
    }
  };
}
