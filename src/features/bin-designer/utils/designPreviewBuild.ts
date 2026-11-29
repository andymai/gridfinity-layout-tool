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
import type { GenerationBridge } from '@/shared/generation/bridge';
import { withSocketNozzle } from '@/shared/generation/socketNozzle';
import { binSplitChunkUnits } from '@/shared/utils/binSplitFit';
import type { BinParams, GenerationResult, SplitPieceMeshEntry } from '../types';
import { validateCompartmentSizes } from './validation';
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
  readonly onError: (message: string) => void;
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

  const compartmentCheck = validateCompartmentSizes(
    params.width,
    params.depth,
    params.wallThickness,
    params.compartments.cols,
    params.compartments.rows,
    params.compartments.thickness,
    params.gridUnitMm,
    params.gridUnitMmY
  );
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
  try {
    for (;;) {
      const lease = await acquireBridgeLease('preview', signal);
      if (!lease) return;
      try {
        const predictedMs = await bridge.estimateGenerate(genParams);
        if (aborted()) return;
        const draft = draftBridgeFor(genParams, draftBridge);

        if (draft && buildsDraftOnly(predictedMs, draft)) {
          assertLiveIdle();
          const result = await draft.generateImmediate(genParams, () => {});
          if (aborted()) return;
          job.onBuilt(toMeshPayload(result), { isDraft: true, splitPieceMeshes: [] });
          return;
        }

        assertLiveIdle();
        const result = await bridge.generateImmediate(
          genParams,
          undefined,
          true,
          exactTimeoutFloorMs(predictedMs)
        );
        if (aborted()) return;

        let splitPieceMeshes: readonly SplitPieceMeshEntry[] = [];
        const maxGrid = needsSplitPieces(params);
        if (maxGrid) {
          const { cutPlanesX, cutPlanesY, splitConnectorConfig } = computeSplitInputs(
            params,
            maxGrid,
            nozzleSizeMm
          );
          assertLiveIdle();
          splitPieceMeshes = toMeshEntries(
            await bridge.generateSplitPreview(params, cutPlanesX, cutPlanesY, {
              splitConnectorConfig,
            })
          );
          if (aborted()) return;
        }
        job.onBuilt(toMeshPayload(result), { isDraft: false, splitPieceMeshes });
        return;
      } catch (e) {
        if (aborted()) return;
        if (isCancel(e)) continue;
        job.onError(e instanceof Error ? e.message : String(e));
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
