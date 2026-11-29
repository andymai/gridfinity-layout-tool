/**
 * Generation flow for `GenerationBridge` — bin and baseplate.
 *
 * Both flows share the same shape:
 *   1. Reject if destroyed.
 *   2. Check the dedup cache; return cached result on hit.
 *   3. Cancel any in-flight request and pending debounce.
 *   4. Set up the resolve/reject promise and the generation timeout.
 *   5. Either debounce or send the worker message immediately.
 *
 * Extracted from the bridge class to keep the state-machine file focused on
 * lifecycle. Each function takes a `BridgeGenerationContext` — a narrow view
 * of the private fields it needs to mutate.
 */

import type { BinParams, ResolvedBaseplateParams, MarginPiece } from '@/shared/types/bin';
import type { GridfinityItem } from '@/shared/types/item';
import type { WorkerMessage } from './types';
import type { AdaptiveDebounce } from './adaptiveDebounce';
import { computeBaseplateTimeoutMs, computeGenerationTimeoutMs } from './generationTimeout';
import { paramsFingerprint } from './bridgeHelpers';
import type { GenerationResultCache } from './resultCache';
import type { ProgressCallback, GenerationResult } from './bridgeTypes';
import { MeshUnavailableError } from './meshDelivery';
import type { PreparedMeshes } from './meshDelivery';
import { isErr } from '@/core/result';
import type { Result, StorageMeshMissingError } from '@/core/result';
import type { RequestMetrics, RequestRun } from './requestMetrics';

export interface BridgeGenerationContext {
  readonly isDestroyed: boolean;
  readonly binCache: GenerationResultCache;
  readonly baseplateCache: GenerationResultCache;
  readonly itemCache: GenerationResultCache;
  readonly adaptiveDebounce: AdaptiveDebounce;
  debounceTimer: ReturnType<typeof setTimeout> | null;
  generationTimer: ReturnType<typeof setTimeout> | null;
  pendingResolve: ((result: GenerationResult) => void) | null;
  pendingReject: ((error: Error) => void) | null;
  /** Posts the pending request under a new id; `resumePreview` sends it again. */
  pendingSend: (() => void) | null;
  /** While an export recovers, a new request waits for `resumePreview`. */
  readonly previewsHeld: boolean;
  currentRequestId: string | null;
  onProgress: ProgressCallback | null;
  cancelCurrentRequest: () => void;
  clearPending: () => void;
  postMessage: (message: WorkerMessage) => void;
  nextRequestId: () => string;
  /** Ensure a worker is initialized; resolves once it is ready for requests. */
  init: () => Promise<void>;
  /** Swap a request's inline mesh assets for refs and gather the files they name. */
  prepareMeshes: (
    message: WorkerMessage
  ) => Promise<Result<PreparedMeshes, StorageMeshMissingError>>;
  /** Send the worker the files it lacks, then the request. */
  postPrepared: (prepared: PreparedMeshes, message: WorkerMessage) => void;
  /** Terminate the current worker and bring up a fresh one. */
  hardResetWorker: () => void;
  readonly requestMetrics: RequestMetrics;
}

/**
 * Dispatch a generation request once the worker is ready, then arm its timeout.
 *
 * `postMessage()` is a no-op when the worker is null, so a request sent while
 * the worker is being (re)created — e.g. immediately after a timeout hard-reset
 * terminated a wedged worker — would otherwise be silently dropped and hang.
 * Awaiting `init()` makes the request wait for a live worker; on the happy path
 * `init()` is an already-resolved cached promise, so this only defers the post
 * by a microtask.
 *
 * The timeout is armed only once `init()` resolves and the message is actually
 * posted, so it measures generation time alone. `init()`'s own settlement is
 * already bounded by `INIT_TIMEOUT_MS` with one retry (see `tryInit`), so a
 * worker that never reports ready is caught there, not here. Arming this timer
 * before `init()` settles double-charges a cold WASM boot against the
 * generation budget: a legitimately slow-but-successful init (occt-wasm on a
 * slow connection or cold cache, within `tryInit`'s own 60s allowance) can by
 * itself exceed a trivial design's 30s `BASE_TIMEOUT_MS`, hard-resetting a
 * worker that was about to come up healthy and rejecting a request that had
 * not started generating anything yet.
 *
 * A design whose mesh file is not on this device yet still generates, without
 * that mesh's pockets; the result says so and stays out of the dedup cache.
 */
function sendWhenReady(
  ctx: BridgeGenerationContext,
  requestId: string,
  timeoutMs: number,
  message: WorkerMessage,
  cache: GenerationResultCache | undefined,
  run: RequestRun | null
): void {
  void ctx
    .init()
    .then(() => ctx.prepareMeshes(message))
    .then(
      (result) => {
        // A newer request superseded this one while the worker was initializing
        // or its mesh files were loading.
        if (ctx.currentRequestId !== requestId) return;
        if (isErr(result)) {
          const reject = ctx.pendingReject;
          ctx.clearPending();
          reject?.(new MeshUnavailableError());
          return;
        }
        const prepared = result.value;
        const resolve = ctx.pendingResolve;
        if (prepared.pending && resolve) {
          cache?.clearPending();
          ctx.pendingResolve = (generated) => resolve({ ...generated, meshesPending: true });
        }
        startGenerationTimeout(ctx, requestId, timeoutMs);
        ctx.postPrepared(prepared, message);
        run?.posted();
      },
      (err: unknown) => {
        if (ctx.currentRequestId !== requestId) return;
        const reject = ctx.pendingReject;
        ctx.clearPending();
        reject?.(err instanceof Error ? err : new Error(String(err)));
      }
    );
}

export function generateBin(
  ctx: BridgeGenerationContext,
  params: BinParams,
  onProgress: ProgressCallback | undefined,
  debounce: boolean,
  withLabelPlates = false,
  minTimeoutMs = 0
): Promise<GenerationResult> {
  // The flag is part of the identity, not just the request: the same params
  // requested without plates (layout planner, thumbnail regeneration) produce a
  // result that does NOT satisfy a later designer request. Sharing one entry
  // would make plates appear or vanish purely on call order.
  const fingerprint = withLabelPlates
    ? `${paramsFingerprint(params)}|plates`
    : paramsFingerprint(params);
  return dispatchGeneration(ctx, {
    dedup: { cache: ctx.binCache, fingerprint },
    timeoutMs: computeGenerationTimeoutMs(params, minTimeoutMs),
    onProgress,
    debounce,
    message: (requestId) => ({ type: 'GENERATE', payload: { params, requestId, withLabelPlates } }),
  });
}

export function generateBaseplate(
  ctx: BridgeGenerationContext,
  params: ResolvedBaseplateParams,
  onProgress: ProgressCallback | undefined,
  debounce: boolean
): Promise<GenerationResult> {
  return dispatchGeneration(ctx, {
    dedup: { cache: ctx.baseplateCache, fingerprint: paramsFingerprint(params) },
    timeoutMs: computeBaseplateTimeoutMs(params),
    onProgress,
    debounce,
    message: (requestId) => ({ type: 'GENERATE_BASEPLATE', payload: { params, requestId } }),
  });
}

/**
 * Generate one detached margin rail. Shares the single-pending-request channel
 * with `generateBaseplate`, so callers await each rail in turn (as the
 * sequential split path already does). No dedup cache — rails are cheap and the
 * orchestrating hook drives them per tiling.
 */
export function generateMargin(
  ctx: BridgeGenerationContext,
  params: ResolvedBaseplateParams,
  margin: MarginPiece
): Promise<GenerationResult> {
  return dispatchGeneration(ctx, {
    timeoutMs: computeBaseplateTimeoutMs(params),
    onProgress: undefined,
    debounce: false,
    message: (requestId) => ({
      type: 'GENERATE_BASEPLATE_MARGIN',
      payload: { params, margin, requestId },
    }),
  });
}

/** Footprint-scaled timeout for generic item generation. */
function computeItemTimeoutMs(item: GridfinityItem): number {
  const cells = Math.max(1, item.envelope.width * item.envelope.depth);
  return Math.min(120_000, 20_000 + cells * 1500);
}

/**
 * Generic item generation — mirrors `generateBaseplate` with its own dedup
 * cache so bin and item fingerprints can't collide.
 */
export function generateItem(
  ctx: BridgeGenerationContext,
  item: GridfinityItem,
  onProgress: ProgressCallback | undefined,
  debounce: boolean
): Promise<GenerationResult> {
  return dispatchGeneration(ctx, {
    dedup: { cache: ctx.itemCache, fingerprint: paramsFingerprint(item) },
    timeoutMs: computeItemTimeoutMs(item),
    onProgress,
    debounce,
    message: (requestId) => ({ type: 'GENERATE_ITEM', payload: { item, requestId } }),
  });
}

interface GenerationDispatch {
  /** Absent for requests that are never deduplicated (margin rails). */
  readonly dedup?: { readonly cache: GenerationResultCache; readonly fingerprint: string };
  readonly timeoutMs: number;
  readonly onProgress: ProgressCallback | undefined;
  readonly debounce: boolean;
  readonly message: (requestId: string) => WorkerMessage;
}

/**
 * The single-pending-request channel every generator shares: a new request
 * cancels the one in flight, optionally waits out the adaptive debounce, and
 * only then claims a request id and posts to the worker.
 */
function dispatchGeneration(
  ctx: BridgeGenerationContext,
  dispatch: GenerationDispatch
): Promise<GenerationResult> {
  if (ctx.isDestroyed) {
    return Promise.reject(new Error('Bridge has been destroyed'));
  }

  const draft = dispatch.message('');
  const { dedup } = dispatch;
  if (dedup) {
    const cached = dedup.cache.get(dedup.fingerprint);
    ctx.requestMetrics.cacheLookup(draft, cached !== null);
    if (cached) return Promise.resolve(cached);
  }

  if (ctx.debounceTimer !== null) {
    clearTimeout(ctx.debounceTimer);
    ctx.debounceTimer = null;
  }

  ctx.cancelCurrentRequest();
  ctx.onProgress = dispatch.onProgress ?? null;

  const run = ctx.requestMetrics.begin(draft);
  const pending = new Promise<GenerationResult>((resolve, reject) => {
    ctx.pendingResolve = resolve;
    ctx.pendingReject = reject;

    const send = (): void => {
      const requestId = ctx.nextRequestId();
      ctx.currentRequestId = requestId;
      run?.sent();
      run?.bind(requestId);
      dedup?.cache.setPending(dedup.fingerprint);
      sendWhenReady(
        ctx,
        requestId,
        dispatch.timeoutMs,
        dispatch.message(requestId),
        dedup?.cache,
        run
      );
    };
    ctx.pendingSend = send;

    if (ctx.previewsHeld) return;
    if (dispatch.debounce) {
      ctx.debounceTimer = setTimeout(() => {
        ctx.debounceTimer = null;
        send();
      }, ctx.adaptiveDebounce.getDelay());
    } else {
      send();
    }
  });
  return run ? run.track(pending) : pending;
}

/**
 * Start a timeout to recover from unresponsive workers (WASM OOM, infinite loops).
 * Cleared in clearPending() when the worker responds (success, error, or cancel).
 */
function startGenerationTimeout(
  ctx: BridgeGenerationContext,
  requestId: string,
  timeoutMs: number
): void {
  if (ctx.generationTimer !== null) {
    clearTimeout(ctx.generationTimer);
    ctx.generationTimer = null;
  }
  ctx.generationTimer = setTimeout(() => {
    if (ctx.currentRequestId === requestId && ctx.pendingReject) {
      const reject = ctx.pendingReject;
      ctx.clearPending();
      // A single-threaded WASM worker blocked inside an uninterruptible
      // synchronous op (e.g. a long boolean union) can't process a CANCEL
      // message, so terminate it outright. Without this, the wedged worker
      // keeps running the doomed generation and every subsequent request
      // queues behind it and times out in turn.
      ctx.hardResetWorker();
      reject(
        new Error(
          'Generation timed out — this design may be too complex. Try reducing grid size or disabling features like magnets, compartments, or wall patterns.'
        )
      );
    }
  }, timeoutMs);
}
