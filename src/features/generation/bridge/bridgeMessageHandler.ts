/**
 * Worker-message handler for `GenerationBridge`.
 *
 * The bridge installs this listener on its worker; the listener routes
 * each WorkerResponse to the appropriate state mutation (generation
 * resolve/reject, export resolve/reject, cache stats, kernel perf stats).
 *
 * Extracted from the bridge class to keep the state-machine file focused on
 * lifecycle. The handler captures the bridge as a `MessageHandlerContext`
 * — a narrow view of the private fields it needs to mutate.
 */

import type { WorkerResponse } from './types';
import type { AdaptiveDebounce } from './adaptiveDebounce';
import type { GenerationResultCache } from './resultCache';
import type {
  ProgressCallback,
  GenerationResult,
  ExportSlot,
  PendingExport,
  PendingExportMap,
  MeshImportOutcome,
} from './bridgeTypes';
import { WorkerCrashedError, WorkerRequestError } from './bridgeTypes';
import type { RequestMetrics } from './requestMetrics';
import type { WorkerResetReason } from '@/shared/generation/generationMetrics';

export interface MessageHandlerContext {
  worker: Worker | null;
  initPromise: Promise<void> | null;
  currentRequestId: string | null;
  warmRequestId: string | null;
  pendingResolve: ((result: GenerationResult) => void) | null;
  pendingReject: ((error: Error) => void) | null;
  onProgress: ProgressCallback | null;
  readonly adaptiveDebounce: AdaptiveDebounce;
  readonly binCache: GenerationResultCache;
  readonly baseplateCache: GenerationResultCache;
  readonly itemCache: GenerationResultCache;
  readonly pendingExports: PendingExportMap;
  readonly pendingEstimates: Map<string, (predictedMs: number | null) => void>;
  readonly pendingImports: Map<
    string,
    {
      readonly resolve: (result: MeshImportOutcome) => void;
      readonly reject: (error: Error) => void;
    }
  >;
  clearPending: () => void;
  clearExportTimer: (pending: PendingExport<unknown>) => void;
  resolveExport: (slot: ExportSlot, requestId: string, result: unknown) => boolean;
  rejectExportByRequestId: (requestId: string, error: Error) => boolean;
  hardResetWorker: (reason?: string, resetReason?: WorkerResetReason) => void;
  readonly requestMetrics: RequestMetrics;
}

/**
 * Install the worker error + message listeners on `ctx.worker`.
 * Caller must have a non-null worker before calling.
 */
export function installMessageHandler(ctx: MessageHandlerContext): void {
  if (!ctx.worker) return;

  // Handle worker crashes (WASM OOM, unrecoverable kernel errors).
  // Without this, a worker crash leaves pending Promises unresolved and the
  // UI stuck in "generating" state forever.
  ctx.worker.addEventListener('error', (e) => {
    e.preventDefault();
    const message = e.message || 'Worker crashed unexpectedly (possible out-of-memory)';

    // Tear down the dead worker so subsequent calls don't post to it.
    // Clearing initPromise allows re-init on the next generate() call.
    if (ctx.worker) {
      ctx.worker.terminate();
      ctx.worker = null;
    }
    ctx.initPromise = null;
    ctx.requestMetrics.workerReset('worker_error');

    if (ctx.pendingReject) {
      const reject = ctx.pendingReject;
      ctx.clearPending();
      reject(new Error(message));
    }

    for (const pending of ctx.pendingExports.values()) {
      ctx.clearExportTimer(pending);
      pending.reject(new WorkerCrashedError(message));
    }
    ctx.pendingExports.clear();

    for (const pending of ctx.pendingImports.values()) {
      pending.reject(new Error(message));
    }
    ctx.pendingImports.clear();
  });

  ctx.worker.addEventListener('message', (event: MessageEvent<WorkerResponse>) => {
    const response = event.data;
    if ('heapBytes' in response && response.heapBytes !== undefined) {
      ctx.requestMetrics.noteHeap(response.requestId, response.heapBytes);
    }

    switch (response.type) {
      case 'PROGRESS':
        if (response.requestId === ctx.currentRequestId && ctx.onProgress) {
          ctx.onProgress(response.stage, response.progress);
        } else {
          // Export requests live in `pendingExports` (keyed by slot, not the
          // live generate requestId) — route their progress to the export's
          // own callback so the export dialog can show a determinate bar.
          for (const pending of ctx.pendingExports.values()) {
            if (pending.requestId === response.requestId) {
              pending.onProgress?.(response.progress);
              break;
            }
          }
        }
        break;

      case 'WARM_DONE':
        if (response.requestId === ctx.warmRequestId) ctx.warmRequestId = null;
        break;

      case 'ESTIMATE_RESULT':
        ctx.pendingEstimates.get(response.requestId)?.(response.predictedMs);
        break;

      case 'IMPORT_MESH_RESULT': {
        const pendingImport = ctx.pendingImports.get(response.requestId);
        if (pendingImport) {
          ctx.pendingImports.delete(response.requestId);
          pendingImport.resolve({
            ok: true,
            asset: response.asset,
            positions: response.positions,
            indices: response.indices,
            suggestedCutDepth: response.suggestedCutDepth,
            volumeMm3: response.volumeMm3,
          });
        }
        break;
      }

      case 'IMPORT_MESH_ERROR': {
        const pendingImport = ctx.pendingImports.get(response.requestId);
        if (pendingImport) {
          ctx.pendingImports.delete(response.requestId);
          pendingImport.resolve({
            ok: false,
            reason: response.reason,
            message: response.error,
          });
        }
        break;
      }

      case 'MESH_RESULT':
        if (response.requestId === ctx.currentRequestId && ctx.pendingResolve) {
          ctx.adaptiveDebounce.recordTiming(response.timingMs);
          const resolve = ctx.pendingResolve;
          const result: GenerationResult = {
            mesh: {
              vertices: response.vertices,
              normals: response.normals,
              indices: response.indices,
              edgeVertices: response.edgeVertices,
              triangleCount: response.triangleCount,
              faceGroups: response.faceGroups,
              coarseLOD: response.coarseLOD,
              ...response.companions,
              labelPlates: response.labelPlates,
              labelTextOverflow: response.labelTextOverflow,
              typeStem: response.typeStem,
              floorTextOmitted: response.floorTextOmitted,
            },
            timingMs: response.timingMs,
            perfSnapshot: response.perfSnapshot,
          };

          // Only one of the three has a request in flight; the other two
          // hold no pending fingerprint and ignore the offer.
          ctx.binCache.commit(result);
          ctx.baseplateCache.commit(result);
          ctx.itemCache.commit(result);

          ctx.clearPending();
          resolve(result);
        }
        break;

      case 'ERROR': {
        const error = new WorkerRequestError(response.error, response.errorCode, response.causes);
        if (response.requestId === ctx.warmRequestId) ctx.warmRequestId = null;
        if (response.requestId === ctx.currentRequestId && ctx.pendingReject) {
          const reject = ctx.pendingReject;
          ctx.clearPending();
          reject(error);
        } else {
          ctx.rejectExportByRequestId(response.requestId, error);
        }
        // A trapped kernel refuses every later request (see isWasmTrap), and a
        // heap grown to the wasm32 ceiling never shrinks; replace the worker
        // now rather than after the next request fails on it.
        if (response.errorCode === 'KERNEL_CRASHED') {
          ctx.hardResetWorker('Worker was reset after a geometry kernel crash', 'kernel_crash');
        } else if (response.errorCode === 'OUT_OF_MEMORY') {
          ctx.hardResetWorker(
            'Worker was reset after the geometry kernel ran out of memory',
            'oom'
          );
        }
        break;
      }

      case 'EXPORT_RESULT':
        ctx.resolveExport('export', response.requestId, {
          data: response.data,
          fileName: response.fileName,
          format: response.format,
          faceGroups: response.faceGroups,
          floorTextOmitted: response.floorTextOmitted,
        });
        break;

      case 'BASEPLATE_EXPORT_RESULT':
        ctx.resolveExport('export', response.requestId, {
          data: response.data,
          fileName: response.fileName,
          format: response.format,
          faceGroups: response.faceGroups,
          textOverflowCount: response.textOverflowCount,
        });
        break;

      case 'DIVIDERS_EXPORT_RESULT':
        ctx.resolveExport('dividers', response.requestId, {
          data: response.data,
          fileName: response.fileName,
        });
        break;

      case 'COMBINED_EXPORT_RESULT':
        ctx.resolveExport('combined', response.requestId, {
          pieces: response.pieces,
          format: response.format,
          faceGroups: response.faceGroups,
          lidFaceGroups: response.lidFaceGroups,
          labelTextOverflow: response.labelTextOverflow,
          floorTextOmitted: response.floorTextOmitted,
          unfinished: response.unfinished,
        });
        break;

      case 'SPLIT_EXPORT_RESULT':
        ctx.resolveExport('split', response.requestId, {
          pieces: response.pieces,
          labelTextOverflow: response.labelTextOverflow,
          floorTextOmitted: response.floorTextOmitted,
        });
        break;

      case 'FIT_TEST_EXPORT_RESULT':
        ctx.resolveExport('fitTest', response.requestId, {
          pieces: response.pieces,
          fileName: response.fileName,
          blockedSeams: response.blockedSeams,
        });
        break;

      case 'SPLIT_PREVIEW_RESULT':
        ctx.resolveExport('splitPreview', response.requestId, {
          pieces: response.pieces,
        });
        break;

      case 'INIT_READY':
      case 'INIT_PROGRESS':
        // Already handled during init
        break;
    }
  });
}
