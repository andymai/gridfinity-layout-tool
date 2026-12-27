/**
 * Export-method implementations for `GenerationBridge`.
 *
 * Every export follows the same template: prepare a slot (which gives us a
 * requestId and rejects any superseded pending request), wrap a Promise that
 * registers the resolve/reject pair against the slot, start the timeout, and
 * post the worker message. Extracted to siblings so the bridge file stays
 * focused on the worker lifecycle + state machine.
 */

import type {
  BinParams,
  ResolvedBaseplateParams,
  SplitConnectorConfig,
  MarginPiece,
  SlideConfig,
} from '@/shared/types/bin';
import type { GridfinityItem } from '@/shared/types/item';
import type {
  WorkerMessage,
  CombinedCompanion,
  ExportCombinedPayload,
  ExportFormat,
  FitTestExportOptions,
  LabelPlateExportOptions,
  LabelPlateExportSpec,
} from './types';
import {
  computeBaseplateExportTimeoutMs,
  computeExportTimeoutMs,
  computeGenerationTimeoutMs,
  computeSplitExportTimeoutMs,
  EXPORT_MAX_TIMEOUT_MS,
} from './generationTimeout';
import { isErr } from '@/core/result';
import type { Result, StorageMeshMissingError } from '@/core/result';
import { MeshUnavailableError } from './meshDelivery';
import type { PreparedMeshes } from './meshDelivery';
import { canRunAgain } from './bridgeTypes';
import { lostItsWorker } from './crashRetry';
import type {
  ExportResult,
  DividersExportResult,
  CombinedExportResult,
  SplitExportResult,
  SplitPreviewResult,
  BaseplateExportResult,
  FitTestExportResult,
  ExportSlot,
  PendingExportMap,
} from './bridgeTypes';
import type { RequestMetrics, RequestRun } from './requestMetrics';
import type { WorkerResetReason } from '@/shared/generation/generationMetrics';
import { getErrorCode } from '@/shared/utils/errors';

export interface BridgeExportContext {
  /** Claim `slot` for a new call; the answer says whether that call is still the latest. */
  claimExportSlot: (slot: ExportSlot) => () => boolean;
  prepareExport: (slot: ExportSlot) => Promise<string>;
  readonly pendingExports: PendingExportMap;
  startExportTimeout: (slot: ExportSlot, requestId: string, timeoutMs: number) => void;
  prepareMeshes: (
    message: WorkerMessage
  ) => Promise<Result<PreparedMeshes, StorageMeshMissingError>>;
  postPrepared: (prepared: PreparedMeshes, message: WorkerMessage) => void;
  /** Replace the worker with a new one, which has a new kernel and an empty heap. */
  resetWorker: (reason: string, resetReason?: WorkerResetReason) => void;
  /** Hold the preview, in flight or in its debounce, as `resetWorker` does. */
  holdPreview: () => void;
  /** Send a held preview to the current worker. */
  resumePreview: () => void;
  readonly requestMetrics: RequestMetrics;
}

interface RunOptions {
  readonly isLatest?: () => boolean;
  /** Times none of the request's sends: a diagnosis builds a failing design many times. */
  readonly untracked?: boolean;
}

/**
 * Run an export request: gather its mesh files, prepare the slot, register the
 * Promise callbacks, start the timeout, and post the worker message. Returned
 * Promise resolves when the worker sends back the result (handled by the
 * message handler).
 *
 * The slot is claimed at call time, because gathering files takes a variable
 * time: an older call that finishes gathering after a newer one must not
 * cancel it and post its stale params, so it rejects as superseded instead. A
 * design whose mesh file is missing rejects rather than export without its
 * pocket. A call that loses its worker after a newer one claimed its slot is
 * superseded too: a caller that ran it again would take the slot back.
 */
function runExport<T>(
  ctx: BridgeExportContext,
  slot: ExportSlot,
  timeoutMs: number,
  buildMessage: (requestId: string) => WorkerMessage,
  onProgress?: (progress: number) => void,
  { isLatest = ctx.claimExportSlot(slot), untracked = false }: RunOptions = {}
): Promise<T> {
  const send = async (run: RequestRun | null): Promise<T> => {
    const result = await ctx.prepareMeshes(buildMessage(''));
    if (!isLatest()) throw new Error('Export superseded');
    if (isErr(result) || result.value.pending) throw new MeshUnavailableError();
    const prepared = result.value;
    const requestId = await ctx.prepareExport(slot);
    if (!isLatest()) throw new Error('Export superseded');
    run?.bind(requestId);
    return new Promise<T>((resolve, reject) => {
      ctx.pendingExports.set(slot, {
        resolve: resolve as (result: unknown) => void,
        reject,
        requestId,
        timer: null,
        onProgress,
      });
      ctx.startExportTimeout(slot, requestId, timeoutMs);
      ctx.postPrepared(prepared, buildMessage(requestId));
      run?.posted();
    });
  };
  const answer = untracked ? send(null) : ctx.requestMetrics.track(buildMessage(''), send);
  return answer.catch((error: unknown) => {
    throw lostItsWorker(error) && !isLatest() ? new Error('Export superseded') : error;
  });
}

export function exportBin(
  ctx: BridgeExportContext,
  params: BinParams,
  format: ExportFormat,
  options?: {
    tolerance?: number;
    angularTolerance?: number;
    onProgress?: (progress: number) => void;
  }
): Promise<ExportResult> {
  return runExport<ExportResult>(
    ctx,
    'export',
    computeExportTimeoutMs(params),
    (requestId) => ({
      type: 'EXPORT',
      payload: {
        params,
        requestId,
        format,
        tolerance: options?.tolerance,
        angularTolerance: options?.angularTolerance,
      },
    }),
    options?.onProgress
  );
}

export function exportDividers(
  ctx: BridgeExportContext,
  params: BinParams
): Promise<DividersExportResult> {
  return runExport<DividersExportResult>(
    ctx,
    'dividers',
    computeExportTimeoutMs(params),
    (requestId) => ({ type: 'EXPORT_DIVIDERS', payload: { params, requestId } })
  );
}

type CombinedAttempt = CombinedExportResult & {
  readonly unfinished?: readonly CombinedCompanion[];
};

/**
 * Export the bin and its companion parts in one worker call. The heap of a
 * wasm32 kernel never shrinks, so the call can run out of memory on a worker
 * that holds earlier previews, or on the parts after a heavy bin:
 * - Out of memory before the bin is done, or a worker that another request
 *   crashed or reset: the call runs once more on a new worker. A second
 *   out-of-memory failure means the bin is too big on its own.
 * - Out of memory on a part: the worker sends back the bin and the parts it
 *   did not build, and each of those runs alone on a new worker.
 * - `rerunAfterCrash`: a request that crashes the kernel itself, for the bin or
 *   for a part alone, runs once more too. The export has one such second try.
 */
export async function exportCombined(
  ctx: BridgeExportContext,
  params: BinParams,
  format: ExportFormat,
  options?: {
    tolerance?: number;
    angularTolerance?: number;
    separatePieces?: boolean;
    bedFit?: { printBed: { widthMm: number; depthMm: number }; nozzleSizeMm: number };
    onProgress?: (progress: number) => void;
    untracked?: boolean;
    only?: ExportCombinedPayload['only'];
    rerunAfterCrash?: boolean;
  }
): Promise<CombinedExportResult> {
  const isLatest = ctx.claimExportSlot('combined');
  const request = (only?: ExportCombinedPayload['only'], onProgress?: (progress: number) => void) =>
    runExport<CombinedAttempt>(
      ctx,
      'combined',
      computeExportTimeoutMs(params),
      (requestId) => ({
        type: 'EXPORT_COMBINED',
        payload: {
          params,
          requestId,
          format,
          tolerance: options?.tolerance,
          angularTolerance: options?.angularTolerance,
          separatePieces: options?.separatePieces,
          bedFit: options?.bedFit,
          only,
        },
      }),
      onProgress,
      { isLatest, untracked: options?.untracked }
    );

  let secondTryLeft = true;
  const requestAgainIf = async (
    helps: (error: unknown) => boolean,
    ...args: Parameters<typeof request>
  ): Promise<CombinedAttempt> => {
    try {
      return await request(...args);
    } catch (error) {
      if (!secondTryLeft || !helps(error)) throw error;
      secondTryLeft = false;
      // The crash reply already replaced the worker, and a second reset would
      // orphan the start of that new worker.
      ctx.holdPreview();
      return request(...args);
    }
  };
  const rerun = options?.rerunAfterCrash === true;
  // A part that runs alone has an empty heap already, so out of memory is final.
  const partHelps = (error: unknown): boolean =>
    rerun && lostItsWorker(error) && getErrorCode(error) !== 'OUT_OF_MEMORY';

  const exportWithRecovery = async (): Promise<CombinedExportResult> => {
    const { unfinished, ...first } = await requestAgainIf(
      rerun ? lostItsWorker : canRunAgain,
      options?.only,
      options?.onProgress
    );
    if (!unfinished || unfinished.length === 0) return first;

    const pieces = [...first.pieces];
    let lidFaceGroups = first.lidFaceGroups;
    for (const [index, companion] of unfinished.entries()) {
      // A newer export owns the worker now; a reset would kill its request.
      if (!isLatest()) throw new Error('Export superseded');
      // The first reset replaces the worker whose heap ran out.
      ctx.resetWorker(
        'Worker was reset to export the next part on a new kernel',
        index === 0 ? 'oom' : 'fresh_kernel'
      );
      const part = await requestAgainIf(partHelps, companion);
      pieces.push(...part.pieces);
      lidFaceGroups ??= part.lidFaceGroups;
      options?.onProgress?.(0.95 + (0.05 * (index + 1)) / unfinished.length);
    }
    return { ...first, pieces, lidFaceGroups };
  };

  try {
    return await exportWithRecovery();
  } finally {
    // Only once the export is over, so the preview cannot take the memory
    // that the export's parts need. A newer combined export owns the worker
    // and the held preview now, and resumes it when it is over.
    if (isLatest()) ctx.resumePreview();
  }
}

export function exportSplitBin(
  ctx: BridgeExportContext,
  params: BinParams,
  cutPlanesX: readonly number[],
  cutPlanesY: readonly number[],
  options?: {
    tolerance?: number;
    angularTolerance?: number;
    splitConnectorConfig?: SplitConnectorConfig;
    format?: ExportFormat;
    untracked?: boolean;
  }
): Promise<SplitExportResult> {
  return runExport<SplitExportResult>(
    ctx,
    'split',
    computeSplitExportTimeoutMs(params, (cutPlanesX.length + 1) * (cutPlanesY.length + 1)),
    (requestId) => ({
      type: 'EXPORT_SPLIT',
      payload: {
        params,
        requestId,
        cutPlanesX,
        cutPlanesY,
        tolerance: options?.tolerance,
        angularTolerance: options?.angularTolerance,
        splitConnectorConfig: options?.splitConnectorConfig,
        format: options?.format,
      },
    }),
    undefined,
    { untracked: options?.untracked }
  );
}

export function generateSplitPreview(
  ctx: BridgeExportContext,
  params: BinParams,
  cutPlanesX: readonly number[],
  cutPlanesY: readonly number[],
  options?: { splitConnectorConfig?: SplitConnectorConfig }
): Promise<SplitPreviewResult> {
  return runExport<SplitPreviewResult>(
    ctx,
    'splitPreview',
    // Interactive preview (re-runs as the user drags cut planes), not a
    // user-committed export — keep the 3-minute preview clamp so a wedged
    // worker is cancelled promptly rather than after the 15-minute export cap.
    computeGenerationTimeoutMs(params),
    (requestId) => ({
      type: 'GENERATE_SPLIT_PREVIEW',
      payload: {
        params,
        requestId,
        cutPlanesX,
        cutPlanesY,
        splitConnectorConfig: options?.splitConnectorConfig,
      },
    })
  );
}

export function generateSplitPreviewRange(
  ctx: BridgeExportContext,
  params: BinParams,
  cutPlanesX: readonly number[],
  cutPlanesY: readonly number[],
  pieceIndices: readonly number[],
  options?: { splitConnectorConfig?: SplitConnectorConfig }
): Promise<SplitPreviewResult> {
  return runExport<SplitPreviewResult>(
    ctx,
    'splitPreview',
    // Interactive preview (see generateSplitPreview) — preview clamp, not export.
    computeGenerationTimeoutMs(params),
    (requestId) => ({
      type: 'GENERATE_SPLIT_PREVIEW_RANGE',
      payload: {
        params,
        requestId,
        cutPlanesX,
        cutPlanesY,
        pieceIndices,
        splitConnectorConfig: options?.splitConnectorConfig,
      },
    })
  );
}

export function exportSplitBinRange(
  ctx: BridgeExportContext,
  params: BinParams,
  cutPlanesX: readonly number[],
  cutPlanesY: readonly number[],
  pieceIndices: readonly number[],
  options?: {
    tolerance?: number;
    angularTolerance?: number;
    splitConnectorConfig?: SplitConnectorConfig;
    format?: ExportFormat;
  }
): Promise<SplitExportResult> {
  return runExport<SplitExportResult>(
    ctx,
    'split',
    computeSplitExportTimeoutMs(params, pieceIndices.length),
    (requestId) => ({
      type: 'EXPORT_SPLIT_RANGE',
      payload: {
        params,
        requestId,
        cutPlanesX,
        cutPlanesY,
        pieceIndices,
        tolerance: options?.tolerance,
        angularTolerance: options?.angularTolerance,
        splitConnectorConfig: options?.splitConnectorConfig,
        format: options?.format,
      },
    })
  );
}

export function exportBaseplate(
  ctx: BridgeExportContext,
  params: ResolvedBaseplateParams,
  format: ExportFormat,
  options?: { tolerance?: number; angularTolerance?: number }
): Promise<BaseplateExportResult> {
  return runExport<BaseplateExportResult>(
    ctx,
    'export',
    computeBaseplateExportTimeoutMs(params),
    (requestId) => ({
      type: 'EXPORT_BASEPLATE',
      payload: {
        params,
        requestId,
        format,
        tolerance: options?.tolerance,
        angularTolerance: options?.angularTolerance,
      },
    })
  );
}

/**
 * Generic item export. Reuses the `'export'` slot and the
 * BASEPLATE_EXPORT_RESULT response (same data/format/fileName shape).
 */
export function exportItem(
  ctx: BridgeExportContext,
  item: GridfinityItem,
  format: ExportFormat,
  options?: { tolerance?: number; angularTolerance?: number }
): Promise<BaseplateExportResult> {
  return runExport<BaseplateExportResult>(ctx, 'export', EXPORT_MAX_TIMEOUT_MS, (requestId) => ({
    type: 'EXPORT_ITEM',
    payload: {
      item,
      requestId,
      format,
      tolerance: options?.tolerance,
      angularTolerance: options?.angularTolerance,
    },
  }));
}

/**
 * Export the standalone dovetail key. Reuses the `'export'` slot and
 * the BASEPLATE_EXPORT_RESULT response (same data/format/fileName shape).
 */
export function exportConnectorKey(
  ctx: BridgeExportContext,
  params: ResolvedBaseplateParams,
  format: ExportFormat,
  options?: { tolerance?: number; angularTolerance?: number }
): Promise<BaseplateExportResult> {
  return runExport<BaseplateExportResult>(
    ctx,
    'export',
    computeBaseplateExportTimeoutMs(params),
    (requestId) => ({
      type: 'EXPORT_CONNECTOR_KEY',
      payload: {
        params,
        requestId,
        format,
        tolerance: options?.tolerance,
        angularTolerance: options?.angularTolerance,
      },
    })
  );
}

/**
 * Export one detached margin rail. Reuses the `'export'` slot and
 * the BASEPLATE_EXPORT_RESULT response (same data/format/fileName shape).
 */
export function exportMargin(
  ctx: BridgeExportContext,
  params: ResolvedBaseplateParams,
  margin: MarginPiece,
  format: ExportFormat,
  options?: { tolerance?: number; angularTolerance?: number }
): Promise<BaseplateExportResult> {
  return runExport<BaseplateExportResult>(
    ctx,
    'export',
    computeBaseplateExportTimeoutMs(params),
    (requestId) => ({
      type: 'EXPORT_BASEPLATE_MARGIN',
      payload: {
        params,
        margin,
        requestId,
        format,
        tolerance: options?.tolerance,
        angularTolerance: options?.angularTolerance,
      },
    })
  );
}

/**
 * Export the connector fit-sample tray. The tray's work (≈30 coupon booleans +
 * embossed labels) is fixed regardless of the user's baseplate footprint, so it
 * uses a fixed generous timeout rather than the footprint-derived budget. Like
 * every other export it runs on the user's (possibly slow) hardware and is
 * cancellable, so it shares the high export ceiling — the timeout only guards
 * against a wedged worker, not interactive wait.
 */
const CONNECTOR_SAMPLE_TIMEOUT_MS = EXPORT_MAX_TIMEOUT_MS;

export function exportConnectorSample(
  ctx: BridgeExportContext,
  params: ResolvedBaseplateParams,
  format: ExportFormat,
  options?: { tolerance?: number; angularTolerance?: number }
): Promise<BaseplateExportResult> {
  return runExport<BaseplateExportResult>(
    ctx,
    'export',
    CONNECTOR_SAMPLE_TIMEOUT_MS,
    (requestId) => ({
      type: 'EXPORT_CONNECTOR_SAMPLE',
      payload: {
        params,
        requestId,
        format,
        tolerance: options?.tolerance,
        angularTolerance: options?.angularTolerance,
      },
    })
  );
}

/**
 * Export swappable label plates. Like the fit-sample tray, the work
 * is small and footprint-independent (a handful of flat plates + text
 * booleans), so it shares the fixed generous export ceiling.
 */
export function exportLabelPlates(
  ctx: BridgeExportContext,
  plates: readonly LabelPlateExportSpec[],
  options: LabelPlateExportOptions,
  format: ExportFormat
): Promise<BaseplateExportResult> {
  return runExport<BaseplateExportResult>(
    ctx,
    'export',
    CONNECTOR_SAMPLE_TIMEOUT_MS,
    (requestId) => ({
      type: 'EXPORT_LABEL_PLATES',
      payload: { plates, options, requestId, format },
    })
  );
}

/**
 * Export the sliding-tray fit-calibration card. Fixed small workload (five
 * rail stubs plus one tray stub), so it shares the fixed export ceiling.
 */
export function exportSlideFitSample(
  ctx: BridgeExportContext,
  format: ExportFormat,
  slide: SlideConfig
): Promise<BaseplateExportResult> {
  return runExport<BaseplateExportResult>(
    ctx,
    'export',
    CONNECTOR_SAMPLE_TIMEOUT_MS,
    (requestId) => ({
      type: 'EXPORT_SLIDE_FIT_SAMPLE',
      payload: { requestId, format, slide },
    })
  );
}

/**
 * Export the divider fit sample. A wall section and one short piece, a fixed
 * small workload whatever the bin's size, so it shares the fixed export ceiling.
 */
export function exportDividerFitSample(
  ctx: BridgeExportContext,
  format: ExportFormat,
  params: BinParams
): Promise<BaseplateExportResult> {
  return runExport<BaseplateExportResult>(
    ctx,
    'export',
    CONNECTOR_SAMPLE_TIMEOUT_MS,
    (requestId) => ({
      type: 'EXPORT_DIVIDER_FIT_SAMPLE',
      // The sample is a wall section and a piece, so a mesh file the design
      // uses, even one not on this device yet, must not hold it back.
      payload: { requestId, format, params: { ...params, meshAssets: undefined, cutouts: [] } },
    })
  );
}

/**
 * Export the cutout fit-test card. The card is a slice of the real bin solid,
 * so it costs a full export-quality generation and takes the bin's own
 * params-derived timeout rather than the fixed coupon ceiling.
 */
export function exportFitTest(
  ctx: BridgeExportContext,
  params: BinParams,
  format: ExportFormat,
  options?: FitTestExportOptions
): Promise<FitTestExportResult> {
  return runExport<FitTestExportResult>(
    ctx,
    'fitTest',
    computeExportTimeoutMs(params),
    (requestId) => ({
      type: 'EXPORT_FIT_TEST',
      payload: { ...options, requestId, params, format },
    })
  );
}

/**
 * Export the label-socket fit-calibration card. Fixed small
 * workload (five socket coupons + one plate), so it shares the fixed
 * generous export ceiling.
 */
export function exportLabelFitSample(
  ctx: BridgeExportContext,
  format: ExportFormat,
  nozzleSizeMm?: number
): Promise<BaseplateExportResult> {
  return runExport<BaseplateExportResult>(
    ctx,
    'export',
    CONNECTOR_SAMPLE_TIMEOUT_MS,
    (requestId) => ({
      type: 'EXPORT_LABEL_FIT_SAMPLE',
      payload: { requestId, format, nozzleSizeMm },
    })
  );
}
