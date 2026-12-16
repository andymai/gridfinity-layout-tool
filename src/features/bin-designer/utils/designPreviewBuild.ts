/**
 * Builds a proposed design for the preview canvas, on the live design's
 * bridge and in the live request's shape (the live nozzle, label plates), so
 * the live build after Apply is a hit in the bridge's result cache. The result
 * goes to the caller, never through the designer store.
 */

import { isErr } from '@/core/result';
import { useSettingsStore } from '@/core/store/settings';
import { useLayoutStore } from '@/core/store/layout';
import { bridgeManager } from '@/shared/generation/bridge';
import type { GenerationBridge, KernelName } from '@/shared/generation/bridge';
import { withSocketNozzle } from '@/shared/generation/socketNozzle';
import { binSplitChunkUnits } from '@/shared/utils/binSplitFit';
import type { BinParams, GenerationResult, SplitPieceMeshEntry } from '../types';
import { validateParamsCompartments } from './validation';
import { directMeshToPayload, toMeshPayload } from './generationPayload';
import { buildsDraftOnly, draftBridgeFor, exactTimeoutFloorMs } from './buildPolicy';
import { acquireBridgeLease, liveBuilding } from './bridgeLease';
import { computeSplitInputs, toMeshEntries } from './splitPieces';

export interface DesignPreviewBuildJob {
  readonly params: BinParams;
  readonly signal: AbortSignal;
  /** A quick mesh to show while the final one builds. */
  readonly onDraft: (mesh: GenerationResult) => void;
  readonly onBuilt: (
    mesh: GenerationResult,
    built: { readonly isDraft: boolean; readonly splitPieceMeshes: readonly SplitPieceMeshEntry[] }
  ) => void;
  readonly onError: (message: string, failure?: PreviewBuildFailure) => void;
  /** False skips the pieces of a design larger than the bed. */
  readonly splitPieces?: boolean;
  /** True leaves the builds out of the generation metrics. */
  readonly untracked?: boolean;
}

/** A build that the kernel refused, as opposed to a refusal before any build. */
export interface PreviewBuildFailure {
  readonly error: unknown;
  readonly kernel: KernelName;
  readonly draft: boolean;
}

/** A live build took the bridge; the preview waits and asks again. */
class LiveBuildTookBridge extends Error {}

function isCancel(e: unknown): boolean {
  return (
    e instanceof LiveBuildTookBridge ||
    (e instanceof Error &&
      (e.message === 'Generation cancelled' || e.message === 'Export superseded'))
  );
}

/** Throw when a live build started since the lease was granted: a send now would cancel it. */
function assertLiveIdle(): void {
  if (liveBuilding()) throw new LiveBuildTookBridge();
}

/**
 * Send `request` on `target`, and free the lease when `signal` aborts first.
 * A generation request that is still the bridge's current one is cancelled
 * too; one that a live build replaced is the live build's now, and stays. A
 * split request is never cancelled: its slot holds no id to tell a newer live
 * split from this one, and that build only runs on in the worker.
 */
async function sendOwned<T>(
  target: GenerationBridge,
  request: () => Promise<T>,
  signal: AbortSignal,
  release: () => void,
  kind: 'generation' | 'split' = 'generation'
): Promise<T> {
  const before = target.currentRequestId;
  const pending = request();
  // A send claims a new request id in the same tick. A result-cache answer
  // claims none, and the id still names someone else's request.
  const claimed = target.currentRequestId;
  const own = kind === 'generation' && claimed !== before ? claimed : null;
  const onAbort = (): void => {
    if (own !== null && target.currentRequestId === own) target.cancel();
    release();
  };
  signal.addEventListener('abort', onAbort, { once: true });
  try {
    return await pending;
  } finally {
    signal.removeEventListener('abort', onAbort);
  }
}

function needsSplitPieces(params: BinParams): { width: number; depth: number } | null {
  const { printBedSize, printBedDepth } = useLayoutStore.getState().layout;
  const maxGrid = binSplitChunkUnits(params, printBedSize, printBedDepth);
  return params.width > maxGrid.width || params.depth > maxGrid.depth ? maxGrid : null;
}

export async function buildDesignPreview(job: DesignPreviewBuildJob): Promise<void> {
  const { params, signal } = job;
  // A call, not a property read: TypeScript would narrow the property to false
  // after the first check, though it changes across every await.
  const aborted = (): boolean => signal.aborted;
  const nozzleSizeMm = useSettingsStore.getState().settings.printSettings.nozzleSizeMm;
  const genParams = withSocketNozzle(params, nozzleSizeMm);

  const compartmentCheck = validateParamsCompartments(params);
  if (isErr(compartmentCheck)) {
    job.onError(compartmentCheck.error.message);
    return;
  }

  const { canBinUseDirectMesh, generateBinDirect } = await import('@/shared/generation/directMesh');
  if (aborted()) return;
  if (canBinUseDirectMesh(genParams)) {
    try {
      const start = performance.now();
      job.onDraft(directMeshToPayload(generateBinDirect(genParams), performance.now() - start));
    } catch {
      // No instant draft for this design; the build below still runs.
    }
  }

  let bridge: GenerationBridge;
  try {
    bridge = await bridgeManager.acquire();
  } catch (e) {
    if (!aborted()) job.onError(e instanceof Error ? e.message : String(e));
    return;
  }
  const draftBridge = await bridgeManager.acquirePreview().catch(() => null);

  // A send begins its metrics run in the same tick, so a live build that
  // supersedes this one later keeps its own.
  const quiet =
    <T>(target: GenerationBridge, request: () => Promise<T>): (() => Promise<T>) =>
    () => {
      if (!job.untracked) return request();
      const unmute = target.requestMetrics.mute();
      try {
        return request();
      } finally {
        unmute();
      }
    };

  // A worker that a reset replaced starts again on the next send. Its failure
  // to start says nothing about the design, so it carries no failure detail.
  // An abort stops the wait at once, so the lease frees before the start ends.
  const engineReady = async (target: GenerationBridge): Promise<boolean> => {
    if (aborted()) return false;
    let onAbort = (): void => undefined;
    const stopped = new Promise<void>((resolve) => {
      onAbort = resolve;
      signal.addEventListener('abort', onAbort, { once: true });
    });
    try {
      await Promise.race([target.init(), stopped]);
      return !aborted();
    } catch (e) {
      if (!aborted()) job.onError(e instanceof Error ? e.message : String(e));
      return false;
    } finally {
      signal.removeEventListener('abort', onAbort);
    }
  };

  /** The split pieces of `params`, cut on `target`, when the design is larger than the bed. */
  const splitPieces = async (
    target: GenerationBridge,
    release: () => void
  ): Promise<readonly SplitPieceMeshEntry[]> => {
    const maxGrid = job.splitPieces === false ? null : needsSplitPieces(params);
    if (!maxGrid) return [];
    const { cutPlanesX, cutPlanesY, splitConnectorConfig } = computeSplitInputs(
      params,
      maxGrid,
      nozzleSizeMm,
      useSettingsStore.getState().settings.splitMode
    );
    assertLiveIdle();
    return toMeshEntries(
      await sendOwned(
        target,
        quiet(target, () =>
          target.generateSplitPreview(params, cutPlanesX, cutPlanesY, { splitConnectorConfig })
        ),
        signal,
        release,
        'split'
      )
    );
  };

  try {
    for (;;) {
      const lease = await acquireBridgeLease('preview', signal);
      if (!lease) return;
      // A discarded build frees the bridge at once, so the next proposal or a
      // background render does not wait for a result nobody will show.
      const send = <T>(target: GenerationBridge, request: () => Promise<T>): Promise<T> =>
        sendOwned(target, quiet(target, request), signal, lease.release);
      let ranOn = bridge;
      try {
        const predictedMs = await bridge.estimateGenerate(genParams);
        if (aborted()) return;
        const draft = draftBridgeFor(genParams, draftBridge);

        if (draft && buildsDraftOnly(predictedMs, draft)) {
          ranOn = draft;
          if (!(await engineReady(draft))) return;
          assertLiveIdle();
          const result = await send(draft, () => draft.generateImmediate(genParams, () => {}));
          if (aborted()) return;
          const pieces = await splitPieces(draft, lease.release);
          if (aborted()) return;
          job.onBuilt(toMeshPayload(result), { isDraft: true, splitPieceMeshes: pieces });
          return;
        }

        if (!(await engineReady(bridge))) return;
        assertLiveIdle();
        const result = await send(bridge, () =>
          bridge.generateImmediate(genParams, undefined, true, exactTimeoutFloorMs(predictedMs))
        );
        if (aborted()) return;
        const pieces = await splitPieces(bridge, lease.release);
        if (aborted()) return;
        job.onBuilt(toMeshPayload(result), { isDraft: false, splitPieceMeshes: pieces });
        return;
      } catch (e) {
        if (aborted()) return;
        if (isCancel(e)) continue;
        job.onError(e instanceof Error ? e.message : String(e), {
          error: e,
          kernel: ranOn.kernel,
          draft: ranOn !== bridge,
        });
        return;
      } finally {
        lease.release();
      }
    }
  } finally {
    bridgeManager.release();
    if (draftBridge) bridgeManager.releasePreview();
  }
}
