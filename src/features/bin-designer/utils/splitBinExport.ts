import { getErrorCode } from '@/shared/utils/errors';
import { captureException } from '@/shared/analytics/posthog';
import {
  getActiveBridge,
  getActiveKernel,
  workerPoolManager,
  type SplitExportResult,
} from '@/shared/generation/bridge';
import type { SplitConnectorConfig } from '@/shared/types/bin';
import type { BinParams, ExportFileFormat } from '@/features/bin-designer/types';
import type { ExportFormat } from '@/shared/generation/bridge';

/**
 * Run a split-bin export through the worker pool when available, falling
 * back to the single bridge if the pool can't be acquired or fails. The
 * fallback errors feed `captureException` so pool regressions are visible.
 *
 * Kept out of `binDownloadHelpers.ts`, whose packaging the server also runs:
 * this one pulls in the bridge and analytics.
 */
export async function runSplitBinExport(
  params: BinParams,
  cutPlanesX: number[],
  cutPlanesY: number[],
  totalPieceCount: number,
  connectorConfig: SplitConnectorConfig,
  format: ExportFileFormat
): Promise<SplitExportResult> {
  // The worker writes STL or STEP; 3MF is packaged on the main thread from
  // STL pieces, so it rides the STL path.
  const workerFormat: ExportFormat = format === 'step' ? 'step' : 'stl';
  const options = { splitConnectorConfig: connectorConfig, format: workerFormat };
  let poolAcquired = false;
  try {
    const pool = await workerPoolManager.acquire();
    poolAcquired = true;
    if (pool.size > 1) {
      const result = await pool.exportSplitBin(
        params,
        cutPlanesX,
        cutPlanesY,
        totalPieceCount,
        options
      );
      workerPoolManager.release();
      poolAcquired = false;
      return result;
    }
    workerPoolManager.release();
    poolAcquired = false;
    const bridge = getActiveBridge();
    if (!bridge) throw new Error('Bridge not available');
    return await bridge.exportSplitBin(params, cutPlanesX, cutPlanesY, options);
  } catch (poolErr) {
    // Every pool worker builds the whole solid, so the single bridge would run
    // out of memory on the same design.
    if (getErrorCode(poolErr) === 'OUT_OF_MEMORY') throw poolErr;
    captureException(poolErr instanceof Error ? poolErr : new Error(String(poolErr)), {
      source: 'bin_export_pool_fallback',
      export_format: format,
      kernel: getActiveKernel(),
    });
    if (poolAcquired) {
      workerPoolManager.release();
      poolAcquired = false;
    }
    const bridge = getActiveBridge();
    if (!bridge) throw new Error('Bridge not available', { cause: poolErr });
    return await bridge.exportSplitBin(params, cutPlanesX, cutPlanesY, options);
  } finally {
    if (poolAcquired) workerPoolManager.release();
  }
}
