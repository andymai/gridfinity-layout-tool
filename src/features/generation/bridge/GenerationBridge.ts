/**
 * Main-thread bridge to the generation Web Worker.
 *
 * Manages worker lifecycle, debounces rapid parameter changes, and supports
 * request cancellation via AbortController pattern.
 *
 * Includes params-level deduplication: if generate() is called with the same
 * parameters as the last successful generation, the cached result is returned
 * immediately without dispatching to the worker.
 *
 * The class itself focuses on the lifecycle state machine. Concern-specific
 * pieces live in sibling modules:
 *   - `bridgeTypes.ts`: public types + `ExportTimeoutError`
 *   - `bridgeHelpers.ts`: `paramsFingerprint`, threading-info validation,
 *     dedup-cache initialization
 *   - `bridgeMessageHandler.ts`: worker `error` + `message` listener install
 *   - `bridgeExports.ts`: the 8 export methods (delegated 1:1 from this class)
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
  WorkerResponse,
  ExportFormat,
  FitTestExportOptions,
  LabelPlateExportOptions,
  LabelPlateExportSpec,
} from './types';
import { AdaptiveDebounce } from './adaptiveDebounce';
import {
  generateBin as generateBinImpl,
  generateBaseplate as generateBaseplateImpl,
  generateMargin as generateMarginImpl,
  generateItem as generateItemImpl,
} from './bridgeGeneration';
import {
  ExportTimeoutError,
  WorkerResetError,
  type ProgressCallback,
  type GenerationResult,
  type ExportResult,
  type DividersExportResult,
  type CombinedExportResult,
  type SplitExportResult,
  type FitTestExportResult,
  type SplitPreviewResult,
  type BaseplateExportResult,
  type ThreadingInfo,
  type ExportSlot,
  type PendingExport,
  type PendingExportMap,
  type MeshImportOutcome,
} from './bridgeTypes';
import type { MeshImportRotation } from '@/shared/generation/meshAsset';
import { isUnsupportedWasmError } from '@/shared/generation/wasmLoadError';
import { WorkerScriptError, WorkerStartError } from '@/shared/generation/workerStartError';
import type { LastStep, ScriptAnswer } from '@/shared/generation/workerStartError';
import { reloadWorkerScript } from '@/features/generation/bridge/workerScript';
import { extractThreadingInfo } from './bridgeHelpers';
import { GenerationResultCache } from './resultCache';
import { installMessageHandler } from './bridgeMessageHandler';
import { MeshDelivery, prepareMeshes } from './meshDelivery';
import { workerTurn } from './workerTurn';
import type { PreparedMeshes } from './meshDelivery';
import { isOk } from '@/core/result';
import type { Result, StorageMeshMissingError } from '@/core/result';
import {
  exportBin as exportBinImpl,
  exportDividers as exportDividersImpl,
  exportCombined as exportCombinedImpl,
  exportSplitBin as exportSplitBinImpl,
  generateSplitPreview as generateSplitPreviewImpl,
  generateSplitPreviewRange as generateSplitPreviewRangeImpl,
  exportSplitBinRange as exportSplitBinRangeImpl,
  exportBaseplate as exportBaseplateImpl,
  exportItem as exportItemImpl,
  exportConnectorKey as exportConnectorKeyImpl,
  exportMargin as exportMarginImpl,
  exportConnectorSample as exportConnectorSampleImpl,
  exportLabelPlates as exportLabelPlatesImpl,
  exportLabelFitSample as exportLabelFitSampleImpl,
  exportSlideFitSample as exportSlideFitSampleImpl,
  exportDividerFitSample as exportDividerFitSampleImpl,
  exportFitTest as exportFitTestImpl,
} from './bridgeExports';
import type { KernelName } from './types';
import type { ExportCombinedPayload } from '@/features/generation/bridge/messages';
import { RequestMetrics } from './requestMetrics';
import type { WorkerResetReason } from '@/shared/generation/generationMetrics';

export type {
  ProgressCallback,
  GenerationResult,
  ExportResult,
  DividersExportResult,
  CombinedExportResult,
  SplitExportResult,
  FitTestExportResult,
  SplitPreviewResult,
  BaseplateExportResult,
  ThreadingInfo,
  MeshImportOutcome,
} from './bridgeTypes';
export { ExportTimeoutError } from './bridgeTypes';

const INIT_TIMEOUT_MS = 60_000;

function stepOf(error: unknown): LastStep {
  return error instanceof WorkerStartError ? error.lastStep : 'none';
}

export class GenerationBridge {
  readonly kernel: KernelName;
  worker: Worker | null = null;
  initPromise: Promise<void> | null = null;
  currentRequestId: string | null = null;
  /** The speculative idle export-warm in flight, until the worker answers it. */
  warmRequestId: string | null = null;
  private warmSeq = 0;
  debounceTimer: ReturnType<typeof setTimeout> | null = null;
  generationTimer: ReturnType<typeof setTimeout> | null = null;
  pendingResolve: ((result: GenerationResult) => void) | null = null;
  pendingReject: ((error: Error) => void) | null = null;
  pendingSend: (() => void) | null = null;
  /**
   * Who holds the previews: an export while it recovers. Kept through generation
   * cleanup: every generation waits for the last `resumePreview`, an edit's new one too.
   */
  private readonly previewHolders = new Set<object>();
  onProgress: ProgressCallback | null = null;
  private requestCounter = 0;
  private destroyed = false;
  /** Settles the in-flight `tryInit` attempt, if any. */
  private abortInit: ((error: Error) => void) | null = null;
  /** Counts `init`'s starts, each with its retry, so an older one can tell it was replaced. */
  private startCount = 0;
  readonly adaptiveDebounce = new AdaptiveDebounce();
  threadingInfo: ThreadingInfo | null = null;

  /**
   * Recent results keyed by params fingerprint, so an edit that lands back on
   * a shape this bridge already built repaints instead of re-running the
   * kernel. One per request kind; the three share a request channel but must
   * not share a key space (a bin and an item can fingerprint alike).
   */
  readonly binCache = new GenerationResultCache();
  readonly baseplateCache = new GenerationResultCache();
  readonly itemCache = new GenerationResultCache();

  /** Pending export requests keyed by slot. Only one per slot at a time. */
  readonly pendingExports: PendingExportMap = new Map();

  /** Pending cost-estimate requests keyed by their requestId. */
  readonly pendingEstimates = new Map<string, (predictedMs: number | null) => void>();
  private estimateSeq = 0;

  /** Pending mesh-import requests keyed by their requestId. */
  readonly pendingImports = new Map<
    string,
    {
      readonly resolve: (result: MeshImportOutcome) => void;
      readonly reject: (error: Error) => void;
    }
  >();
  private importSeq = 0;

  /** The mesh files this bridge's worker holds. */
  private readonly meshDelivery = new MeshDelivery();

  /** Latest call per export slot, counted at call time. */
  private readonly exportCalls = new Map<ExportSlot, number>();

  readonly requestMetrics: RequestMetrics;

  constructor(kernel: KernelName = 'occt-wasm') {
    this.kernel = kernel;
    this.requestMetrics = new RequestMetrics(kernel);
  }

  /**
   * Initialize the worker. Resolves when the worker signals INIT_READY.
   * Safe to call multiple times (returns cached promise).
   *
   * Retries once on failure to recover from transient network errors,
   * CDN edge cache misses, and service worker update races — but not when the
   * browser has already told us it cannot compile the binary.
   *
   * A start that a reset replaces settles with the newer start, and leaves
   * that one's worker alone. After a start that failed, the next call starts
   * again: the bridge can outlive the network error that stopped it.
   */
  init(): Promise<void> {
    if (this.destroyed) {
      return Promise.reject(new Error('Bridge has been destroyed'));
    }

    if (this.initPromise) {
      return this.initPromise;
    }

    const start = ++this.startCount;
    this.initPromise = this.tryInit()
      .catch(async (firstError: unknown) => {
        let script = await this.reloadFailedScript(firstError);
        if (this.destroyed || this.startCount !== start) throw firstError;
        this.worker?.terminate();
        this.worker = null;

        // A browser that cannot compile the kernel's instruction set fails the
        // retry identically, for a second multi-megabyte download.
        if (isUnsupportedWasmError(firstError)) throw firstError;

        const firstStep = stepOf(firstError);
        const engineIsSuspect = firstStep === 'download' || firstStep === 'compile';

        return this.tryInit(engineIsSuspect || undefined).catch(async (retryError: unknown) => {
          // Joined with the first error, it can read as one that a new start fixes.
          if (isUnsupportedWasmError(retryError)) throw retryError;
          const message = retryError instanceof Error ? retryError.message : String(retryError);
          const firstMessage =
            firstError instanceof Error ? firstError.message : String(firstError);
          script ??= await this.reloadFailedScript(retryError);
          throw new WorkerStartError(
            `${message} (first attempt: ${firstMessage})`,
            stepOf(retryError),
            firstStep,
            script
          );
        });
      })
      .catch((error: unknown) => {
        if (this.destroyed) throw error;
        if (this.startCount !== start) return this.init();
        this.worker?.terminate();
        this.worker = null;
        // Kept for a browser that cannot run the kernel, where a new start only
        // downloads it again.
        if (!isUnsupportedWasmError(error)) this.initPromise = null;
        throw error;
      });

    return this.initPromise;
  }

  private async reloadFailedScript(error: unknown): Promise<ScriptAnswer | undefined> {
    if (!(error instanceof WorkerScriptError)) return undefined;
    return new Promise((resolve, reject) => {
      const request = new AbortController();
      const abort = (reason: Error): void => {
        reject(reason);
        request.abort();
      };
      this.abortInit = abort;
      void reloadWorkerScript(request).then((answer) => {
        if (this.abortInit === abort) this.abortInit = null;
        resolve(answer);
      });
    });
  }

  /** Single init attempt: create worker, send INIT, wait for INIT_READY. */
  private tryInit(reloadEngine?: true): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      let lastStep: LastStep = 'none';
      let timer: ReturnType<typeof setTimeout> | null = null;
      let worker: Worker | null = null;

      const teardown = (): void => {
        if (timer !== null) {
          clearTimeout(timer);
          timer = null;
        }
        this.abortInit = null;
        turn.end();
        worker?.removeEventListener('message', onInitMessage);
        worker?.removeEventListener('error', onInitError);
      };
      this.abortInit = (error: Error): void => {
        teardown();
        reject(error);
      };

      const onInitError = (e: ErrorEvent): void => {
        // Rejecting below handles this, so stop it also surfacing as an uncaught
        // window-level error (same reason bridgeMessageHandler does).
        e.preventDefault();
        // When a worker script fails to load (network error, CSP block, missing module),
        // the ErrorEvent.message is often empty. Build a diagnostic message from whatever
        // fields are available so the error is actionable in telemetry.
        const detail =
          e.message ||
          (e.filename ? `loading ${e.filename}${e.lineno ? `:${e.lineno}` : ''}` : '') ||
          'script failed to load (possible network error, CSP restriction, or unsupported browser)';
        teardown();
        const StartError = lastStep === 'none' ? WorkerScriptError : WorkerStartError;
        reject(new StartError(`Worker failed to initialize: ${detail}`, lastStep));
      };

      const armTimeout = (): void => {
        if (timer !== null) clearTimeout(timer);
        timer = setTimeout(() => {
          teardown();
          reject(
            new WorkerStartError(
              `Worker failed to initialize: kernel '${this.kernel}' did not report ready within ${
                INIT_TIMEOUT_MS / 1000
              }s`,
              lastStep
            )
          );
        }, INIT_TIMEOUT_MS);
      };

      const onInitMessage = (event: MessageEvent<WorkerResponse>): void => {
        turn.end();
        if (event.data.type === 'INIT_PROGRESS') {
          const { step } = event.data;
          const extendsWait = step === 'loaded' || step === lastStep;
          lastStep = step;
          if (timer !== null && extendsWait) armTimeout();
        } else if (event.data.type === 'INIT_READY') {
          teardown();
          this.threadingInfo = extractThreadingInfo(event.data);
          this.setupMessageHandler();
          resolve();
        } else if (event.data.type === 'ERROR') {
          // A kernel that is still loading refuses a warm; that does not fail the start.
          if (event.data.requestId === this.warmRequestId) {
            this.warmRequestId = null;
            return;
          }
          teardown();
          reject(new WorkerStartError(event.data.error, lastStep));
        } else if (event.data.type === 'WARM_DONE') {
          // A warm that waits for its fonts gives up when another request comes.
          if (event.data.requestId === this.warmRequestId) this.warmRequestId = null;
        }
      };

      const turn = workerTurn(() => {
        try {
          worker = new Worker(new URL('../worker/generation.worker.ts', import.meta.url), {
            type: 'module',
          });
          this.worker = worker;
          this.meshDelivery.reset();
          this.warmRequestId = null;

          // A worker that loads but then stalls inside WASM init emits neither a
          // message nor an error event, so without this the promise never settles:
          // wasmStatus stays 'loading' and the preview sits on a bare spinner with
          // no error text and no retry affordance.
          armTimeout();

          worker.addEventListener('message', onInitMessage);
          worker.addEventListener('error', onInitError);

          this.postMessage({ type: 'INIT', kernel: this.kernel, reloadEngine });
        } catch (e) {
          teardown();
          reject(e instanceof Error ? e : new Error(String(e)));
        }
      });
      turn.take();
    });
  }

  /**
   * Generate bin mesh — debounced. `minTimeoutMs` raises the generation-timeout
   * floor (never lowers it, still bounded by the preview ceiling) so a slow
   * device can arm its own measured-cost budget over the reference-tuned static
   * one; see `computeGenerationTimeoutMs`.
   */
  generate(
    params: BinParams,
    onProgress?: ProgressCallback,
    withLabelPlates = false,
    minTimeoutMs = 0
  ): Promise<GenerationResult> {
    return generateBinImpl(this, params, onProgress, true, withLabelPlates, minTimeoutMs);
  }

  /** Generate immediately without debounce — for initial generation or user-triggered regeneration. */
  generateImmediate(
    params: BinParams,
    onProgress?: ProgressCallback,
    withLabelPlates = false,
    minTimeoutMs = 0
  ): Promise<GenerationResult> {
    return generateBinImpl(this, params, onProgress, false, withLabelPlates, minTimeoutMs);
  }

  /**
   * Predict the cost of generating `params` from the worker's cache state and
   * last observed stage timings. Resolves `null` when the worker has no
   * history, or doesn't answer within the timeout — the worker is single-
   * threaded, so no answer means a generation is already in flight, i.e.
   * things ARE slow. Callers must treat `null` as slow.
   */
  estimateGenerate(params: BinParams, timeoutMs = 30): Promise<number | null> {
    if (this.isDestroyed || !this.worker) return Promise.resolve(null);
    const requestId = `estimate-${++this.estimateSeq}`;
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.pendingEstimates.delete(requestId);
        resolve(null);
      }, timeoutMs);
      this.pendingEstimates.set(requestId, (predictedMs) => {
        clearTimeout(timer);
        this.pendingEstimates.delete(requestId);
        resolve(predictedMs);
      });
      const message: WorkerMessage = { type: 'ESTIMATE', payload: { params, requestId } };
      void this.prepareMeshes(message).then(
        (prepared) => {
          if (isOk(prepared) && this.pendingEstimates.has(requestId)) {
            this.postPrepared(prepared.value, message);
          }
        },
        () => {}
      );
    });
  }

  /**
   * Parse + normalize an uploaded STL into a compressed `MeshAsset` in the
   * worker. The file buffer is transferred (the caller's copy is detached).
   * Import failures (broken mesh, bad format) resolve as `ok: false`; the
   * promise rejects only on worker-lifecycle failures.
   */
  async importMesh(
    buffer: ArrayBuffer,
    fileName: string,
    rotation?: MeshImportRotation
  ): Promise<MeshImportOutcome> {
    // The answers of a worker that is not ready yet are not read. A reset during the
    // wait starts another worker.
    let start: Promise<void>;
    do {
      if (this.isDestroyed) throw new Error('Bridge not initialized');
      start = this.init();
      await start;
    } while (this.initPromise !== start);
    const requestId = `import-${++this.importSeq}`;
    return new Promise((resolve, reject) => {
      this.pendingImports.set(requestId, { resolve, reject });
      this.worker?.postMessage(
        { type: 'IMPORT_MESH', payload: { requestId, buffer, fileName, rotation } },
        [buffer]
      );
    });
  }

  /**
   * Speculatively build the export-quality (fused) shell during idle so a
   * subsequent export skips the deferred socket↔body fuse. Best-effort and
   * fire-and-forget: skipped when the worker is busy or already warming, and
   * cleared when the worker answers. A new generation simply queues behind an
   * in-flight warm (the separate Manifold draft worker keeps the preview
   * responsive).
   */
  warmExport(params: BinParams): void {
    if (this.isDestroyed || !this.worker) return;
    if (this.warmRequestId || this.currentRequestId) return;
    const requestId = `warm-${++this.warmSeq}`;
    this.warmRequestId = requestId;
    const message: WorkerMessage = { type: 'WARM', payload: { params, requestId } };
    // A warm without a mesh's file would build a solid no export can use.
    void this.prepareMeshes(message).then(
      (prepared) => {
        // The worker this warm was for is gone.
        if (this.warmRequestId !== requestId) return;
        if (!isOk(prepared) || prepared.value.pending || this.currentRequestId) {
          this.warmRequestId = null;
        } else {
          this.postPrepared(prepared.value, message);
        }
      },
      () => {
        if (this.warmRequestId === requestId) this.warmRequestId = null;
      }
    );
  }

  /** Cancel any in-flight generation request */
  cancel(): void {
    if (this.debounceTimer !== null) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
    this.cancelCurrentRequest();
  }

  /**
   * Terminate the current worker and bring up a fresh one.
   *
   * A single-threaded WASM worker blocked inside an uninterruptible synchronous
   * op (e.g. a long boolean union) cannot process a CANCEL message, so the only
   * real recovery is to kill it. Used by the generation-timeout circuit breaker:
   * without this, one over-budget generation wedges the worker and every later
   * generation queues behind it and times out in turn. A replacement worker is
   * started eagerly so the next generation doesn't pay the full init latency.
   *
   * A preview that went down with the old worker is sent to the new one. The
   * request that caused the reset must be cleared or rejected first, or it
   * would run again.
   */
  hardResetWorker(
    reason = 'Worker was reset after a generation timeout',
    resetReason: WorkerResetReason = 'timeout'
  ): void {
    if (this.destroyed) return;
    this.requestMetrics.workerReset(resetReason);
    this.abortInit?.(new WorkerResetError(reason));
    if (this.worker) {
      this.worker.terminate();
      this.worker = null;
    }
    this.initPromise = null;
    // Any export in flight was running on the worker we just killed; reject it
    // so its caller fails fast instead of hanging until its own export timeout.
    for (const pending of this.pendingExports.values()) {
      this.clearExportTimer(pending);
      pending.reject(new WorkerResetError(reason));
    }
    this.pendingExports.clear();
    for (const pending of this.pendingImports.values()) {
      pending.reject(new Error('Worker was reset'));
    }
    this.pendingImports.clear();
    // Errors here surface on the next generation's init() await; swallow the
    // unhandled rejection from this eager warm-up.
    void this.init().catch(() => {});
    // A preview still in its debounce has no request id yet, and sends itself.
    if (this.currentRequestId !== null && !this.previewsHeld) this.pendingSend?.();
  }

  /**
   * Replace the worker so the next request runs on a new kernel. The preview
   * is held first: a generation in flight would otherwise time out later and
   * reset the new worker under that request, and one that waits for its
   * debounce would take the new kernel's memory.
   */
  resetWorker(reason: string, resetReason: WorkerResetReason = 'fresh_kernel'): void {
    this.holdPreview();
    this.hardResetWorker(reason, resetReason);
  }

  /**
   * Stop the pending generation, in flight or in its debounce, but keep its
   * promise: the preview hook ignores a cancelled generation, so a cancel
   * would leave the preview loading until the next edit. Until
   * `resumePreview`, a newer generation replaces it as usual but waits too.
   */
  holdPreview(holder: object = this): void {
    this.previewHolders.add(holder);
    if (!this.pendingSend) return;
    if (this.debounceTimer !== null) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
    this.clearGenerationTimer();
    // A late answer to the old request belongs to no one now.
    this.currentRequestId = null;
  }

  /** Send the generation that waits, if any, to the current worker. */
  resumePreview(holder: object = this): void {
    if (this.previewHolders.delete(holder) && !this.previewsHeld) this.pendingSend?.();
  }

  get previewsHeld(): boolean {
    return this.previewHolders.size > 0;
  }

  /** Terminate the worker and clean up all resources */
  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;

    // An init attempt that outlives its bridge keeps a live timeout: it would
    // fire minutes later as a bogus "did not report ready" on a worker that
    // was terminated here, and its awaiter would tear down whatever bridge
    // had replaced this one by then.
    this.abortInit?.(new Error('Bridge destroyed'));
    this.cancel();

    for (const pending of this.pendingExports.values()) {
      this.clearExportTimer(pending);
      pending.reject(new Error('Bridge destroyed'));
    }
    this.pendingExports.clear();
    for (const pending of this.pendingImports.values()) {
      pending.reject(new Error('Bridge destroyed'));
    }
    this.pendingImports.clear();

    if (this.worker) {
      // terminate() frees the entire WASM heap — no explicit cleanup needed
      this.worker.terminate();
      this.worker = null;
    }

    this.initPromise = null;
    this.onProgress = null;
    this.adaptiveDebounce.reset();
    this.binCache.clear();
    this.baseplateCache.clear();
    this.itemCache.clear();
  }

  // ── Export methods (delegate to bridgeExports) ────────────────────

  exportBin(
    params: BinParams,
    format: ExportFormat,
    options?: {
      tolerance?: number;
      angularTolerance?: number;
      onProgress?: (progress: number) => void;
    }
  ): Promise<ExportResult> {
    return exportBinImpl(this, params, format, options);
  }

  exportDividers(params: BinParams): Promise<DividersExportResult> {
    return exportDividersImpl(this, params);
  }

  exportCombined(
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
    return exportCombinedImpl(this, params, format, options);
  }

  exportSplitBin(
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
    return exportSplitBinImpl(this, params, cutPlanesX, cutPlanesY, options);
  }

  generateSplitPreview(
    params: BinParams,
    cutPlanesX: readonly number[],
    cutPlanesY: readonly number[],
    options?: { splitConnectorConfig?: SplitConnectorConfig }
  ): Promise<SplitPreviewResult> {
    return generateSplitPreviewImpl(this, params, cutPlanesX, cutPlanesY, options);
  }

  generateSplitPreviewRange(
    params: BinParams,
    cutPlanesX: readonly number[],
    cutPlanesY: readonly number[],
    pieceIndices: readonly number[],
    options?: { splitConnectorConfig?: SplitConnectorConfig }
  ): Promise<SplitPreviewResult> {
    return generateSplitPreviewRangeImpl(
      this,
      params,
      cutPlanesX,
      cutPlanesY,
      pieceIndices,
      options
    );
  }

  exportSplitBinRange(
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
    return exportSplitBinRangeImpl(this, params, cutPlanesX, cutPlanesY, pieceIndices, options);
  }

  generateBaseplate(
    params: ResolvedBaseplateParams,
    onProgress?: ProgressCallback
  ): Promise<GenerationResult> {
    return generateBaseplateImpl(this, params, onProgress, true);
  }

  /** Used by the worker pool for parallel split piece generation. */
  generateBaseplateImmediate(
    params: ResolvedBaseplateParams,
    onProgress?: ProgressCallback
  ): Promise<GenerationResult> {
    return generateBaseplateImpl(this, params, onProgress, false);
  }

  /** Generate one detached margin rail. */
  generateMargin(params: ResolvedBaseplateParams, margin: MarginPiece): Promise<GenerationResult> {
    return generateMarginImpl(this, params, margin);
  }

  exportBaseplate(
    params: ResolvedBaseplateParams,
    format: ExportFormat,
    options?: { tolerance?: number; angularTolerance?: number }
  ): Promise<BaseplateExportResult> {
    return exportBaseplateImpl(this, params, format, options);
  }

  /** Generate any registered item kind (envelope + discriminated structure). */
  generateItem(item: GridfinityItem, onProgress?: ProgressCallback): Promise<GenerationResult> {
    return generateItemImpl(this, item, onProgress, true);
  }

  /** Generate an item immediately (no debounce) — used for thumbnails/export warmup. */
  generateItemImmediate(
    item: GridfinityItem,
    onProgress?: ProgressCallback
  ): Promise<GenerationResult> {
    return generateItemImpl(this, item, onProgress, false);
  }

  exportItem(
    item: GridfinityItem,
    format: ExportFormat,
    options?: { tolerance?: number; angularTolerance?: number }
  ): Promise<BaseplateExportResult> {
    return exportItemImpl(this, item, format, options);
  }

  exportConnectorKey(
    params: ResolvedBaseplateParams,
    format: ExportFormat,
    options?: { tolerance?: number; angularTolerance?: number }
  ): Promise<BaseplateExportResult> {
    return exportConnectorKeyImpl(this, params, format, options);
  }

  /** Export one detached margin rail. */
  exportMargin(
    params: ResolvedBaseplateParams,
    margin: MarginPiece,
    format: ExportFormat,
    options?: { tolerance?: number; angularTolerance?: number }
  ): Promise<BaseplateExportResult> {
    return exportMarginImpl(this, params, margin, format, options);
  }

  exportConnectorSample(
    params: ResolvedBaseplateParams,
    format: ExportFormat,
    options?: { tolerance?: number; angularTolerance?: number }
  ): Promise<BaseplateExportResult> {
    return exportConnectorSampleImpl(this, params, format, options);
  }

  exportLabelPlates(
    plates: readonly LabelPlateExportSpec[],
    options: LabelPlateExportOptions,
    format: ExportFormat
  ): Promise<BaseplateExportResult> {
    return exportLabelPlatesImpl(this, plates, options, format);
  }

  exportLabelFitSample(
    format: ExportFormat,
    nozzleSizeMm?: number
  ): Promise<BaseplateExportResult> {
    return exportLabelFitSampleImpl(this, format, nozzleSizeMm);
  }

  exportSlideFitSample(format: ExportFormat, slide: SlideConfig): Promise<BaseplateExportResult> {
    return exportSlideFitSampleImpl(this, format, slide);
  }

  exportDividerFitSample(format: ExportFormat, params: BinParams): Promise<BaseplateExportResult> {
    return exportDividerFitSampleImpl(this, format, params);
  }

  exportFitTest(
    params: BinParams,
    format: ExportFormat,
    options?: FitTestExportOptions
  ): Promise<FitTestExportResult> {
    return exportFitTestImpl(this, params, format, options);
  }

  /** Whether the bridge has been destroyed */
  get isDestroyed(): boolean {
    return this.destroyed;
  }

  /** Get threading information after initialization. Returns null if not yet initialized. */
  getThreadingInfo(): ThreadingInfo | null {
    return this.threadingInfo;
  }

  // ── Internal helpers (used by sibling modules + this class) ───────

  claimExportSlot(slot: ExportSlot): () => boolean {
    const call = (this.exportCalls.get(slot) ?? 0) + 1;
    this.exportCalls.set(slot, call);
    return () => this.exportCalls.get(slot) === call;
  }

  /**
   * Prepare an export slot: check destroyed state, ensure worker is initialized,
   * reject any existing pending export on the same slot, and return a new request ID.
   */
  async prepareExport(slot: ExportSlot): Promise<string> {
    if (this.destroyed) {
      throw new Error('Bridge has been destroyed');
    }

    await this.init();

    const existing = this.pendingExports.get(slot);
    if (existing) {
      this.clearExportTimer(existing);
      existing.reject(new Error('Export superseded'));
      this.pendingExports.delete(slot);
    }

    return this.nextRequestId();
  }

  /** Resolve a pending export by slot, if the request ID matches. */
  resolveExport(slot: ExportSlot, requestId: string, result: unknown): boolean {
    const pending = this.pendingExports.get(slot);
    if (pending && pending.requestId === requestId) {
      this.pendingExports.delete(slot);
      this.clearExportTimer(pending);
      pending.resolve(result);
      return true;
    }
    return false;
  }

  /** Reject a pending export by request ID, checking all slots. */
  rejectExportByRequestId(requestId: string, error: Error): boolean {
    for (const [slot, pending] of this.pendingExports) {
      if (pending.requestId === requestId) {
        this.pendingExports.delete(slot);
        this.clearExportTimer(pending);
        pending.reject(error);
        return true;
      }
    }
    return false;
  }

  /** Clear an export's timeout timer, if any. */
  clearExportTimer(pending: PendingExport<unknown>): void {
    if (pending.timer !== null) {
      clearTimeout(pending.timer);
      pending.timer = null;
    }
  }

  /**
   * Start a timeout that recovers from an in-flight export the worker never
   * answers. On fire, removes the pending entry, hard-resets the worker (a
   * worker wedged in a long synchronous export can't process a CANCEL, exactly
   * as on the generation path), and rejects with an `ExportTimeoutError`.
   */
  startExportTimeout(slot: ExportSlot, requestId: string, timeoutMs: number): void {
    const pending = this.pendingExports.get(slot);
    if (!pending) return;
    pending.timer = setTimeout(() => {
      const current = this.pendingExports.get(slot);
      if (!current || current.requestId !== requestId) return;
      this.pendingExports.delete(slot);
      current.timer = null;
      // Drop this slot before resetting so hardResetWorker doesn't also reject
      // it with the generic reset error — it gets the specific timeout error.
      this.hardResetWorker();
      current.reject(new ExportTimeoutError());
    }, timeoutMs);
  }

  private setupMessageHandler(): void {
    installMessageHandler(this);
  }

  cancelCurrentRequest(): void {
    if (this.currentRequestId && this.worker) {
      this.postMessage({ type: 'CANCEL', requestId: this.currentRequestId });
    }

    if (this.pendingReject) {
      const reject = this.pendingReject;
      this.clearPending();
      reject(new Error('Generation cancelled'));
    }
  }

  clearPending(): void {
    this.clearGenerationTimer();
    this.pendingResolve = null;
    this.pendingReject = null;
    this.pendingSend = null;
    this.currentRequestId = null;
    this.onProgress = null;
    this.binCache.clearPending();
    this.baseplateCache.clearPending();
    this.itemCache.clearPending();
  }

  private clearGenerationTimer(): void {
    if (this.generationTimer !== null) {
      clearTimeout(this.generationTimer);
      this.generationTimer = null;
    }
  }

  postMessage(message: WorkerMessage): void {
    this.worker?.postMessage(message);
  }

  prepareMeshes(message: WorkerMessage): Promise<Result<PreparedMeshes, StorageMeshMissingError>> {
    return prepareMeshes(message);
  }

  /** Send the worker the files `prepared` names that it lacks, then `message`. */
  postPrepared(prepared: PreparedMeshes, message: WorkerMessage): void {
    for (const put of this.meshDelivery.messagesFor(prepared.files)) {
      this.worker?.postMessage(put.message, put.transfer);
    }
    this.postMessage(prepared.apply(message));
  }

  nextRequestId(): string {
    return `gen_${++this.requestCounter}_${Date.now()}`;
  }
}
