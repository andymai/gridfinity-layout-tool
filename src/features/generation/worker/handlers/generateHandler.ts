/**
 * GENERATE + GENERATE_BASEPLATE message handlers.
 */

import type {
  GenerateMessage,
  GenerateBaseplateMessage,
  GenerateBaseplateMarginMessage,
  WarmMessage,
  LidMeshData,
  SlideTrayMeshData,
  MeshData,
} from '../../bridge/types';
import { generateBin } from '../generators/binGenerator';
import { generateBaseplate } from '../generators/baseplateGenerator';
import { generateMargin } from '../generators/baseplateMargin';
import { generateLid, generateStackPlate } from '../generators/lidOrchestrator';
import { generateSlideTray } from '../generators/slideOrchestrator';
import { generateDetachableFeetMesh } from '../generators/detachableFeetOrchestrator';
import { generateKnifeRest } from '../generators/knifeRestBuilder';
import { generateSlantSupport } from '../generators/slantSupportBuilder';
import { generateLabelPlates } from '../generators/labelPlateGenerator';
import { ensureDesignFonts } from '../wasmInstantiator';
import { planTypeStem } from '../generators/typeStemGuard';
import { planLabelTextOverflow } from '../generators/labelTextFit';
import { floorTextReport } from '../generators/floorTextReport';
import type { BinParams } from '@/shared/types/bin';
import { isAbortError } from '../generators/utils/abort';
import { prepareMeshImprints } from '../generators/meshImprint';
import { prepareFloorTexture } from '../generators/floorTexture';
import {
  runGeneration,
  runPreview,
  runWarm,
  reportProgress,
  getActiveRequestId,
  respond,
} from './workerContext';

/**
 * Decode any referenced mesh imprint assets before the synchronous pipeline
 * runs (the imprint stage consumes the prepared cache). Best-effort: on
 * failure the stage no-ops and the bin renders without pockets rather than
 * failing the whole generation.
 */
async function prepareImprintsSafe(params: GenerateMessage['payload']['params']): Promise<void> {
  try {
    await prepareMeshImprints(params);
  } catch (e) {
    console.warn('[BinGen] mesh imprint prepare failed; generating without pockets:', e);
  }
}

let endWarmWait: (() => void) | null = null;

/**
 * End a warm that still waits for its fonts. The worker calls this for every
 * request: a warm that built later would replace the last solid of a newer
 * design, and no timeout ends a warm whose font never comes.
 */
export function giveUpWaitingWarm(): void {
  endWarmWait?.();
}

/**
 * Speculative idle warm: build the export-quality (fused) shell so the next
 * export skips the deferred socket↔body fuse. Best-effort, no mesh returned.
 */
export async function handleWarm(message: WarmMessage): Promise<void> {
  const { params, requestId } = message.payload;
  const givenUp = new Promise<false>((resolve) => {
    endWarmWait = () => resolve(false);
  });
  // The next export takes the solid of this build as it is.
  const hasFonts = await Promise.race([ensureDesignFonts(params).then(() => true), givenUp]);
  if (!hasFonts) {
    respond({ type: 'WARM_DONE', requestId });
    return;
  }
  runWarm(requestId, (signal) => {
    generateBin(params, undefined, true, signal);
  });
}

export function handleGenerate(message: GenerateMessage): Promise<void> {
  const { params, requestId } = message.payload;
  return runPreview(
    requestId,
    () => buildBinPreview(message),
    async () => {
      // Text geometry is built synchronously and drops silently when its face is
      // missing, so every family the design references has to be registered before
      // the pipeline runs, not merely requested.
      await ensureDesignFonts(params);
      await prepareImprintsSafe(params);
      await prepareFloorTexture(params, false);
    }
  );
}

function buildBinPreview(message: GenerateMessage): void {
  const { params, requestId, withLabelPlates: wantPlates = false } = message.payload;
  runGeneration(
    (signal, perf): MeshData => {
      const onProgress = (stage: string, progress: number) => {
        if (getActiveRequestId() !== requestId) return;
        reportProgress(requestId, stage as 'base' | 'shell' | 'features' | 'merge', progress);
      };
      const binMesh = generateBin(params, onProgress, false, signal, perf);
      // Lid runs sequentially after the bin so a single abort cancels both.
      // The lid is a SECONDARY feature: an OCCT exception during lid build
      // (e.g., on a degenerate polygon footprint) must not poison the
      // already-computed bin mesh. Wrap to fall back to bin-only output;
      // re-throw cancellations so abort still aborts the whole request.
      let lidMesh: LidMeshData | null = null;
      try {
        lidMesh = generateLid(params, onProgress, false, signal);
      } catch (e) {
        if (isAbortError(e)) throw e;

        console.warn('[BinGen] Lid generation failed; falling back to bin-only:', e);
      }
      // The sliding tray is independent of the lid, so it is resolved before
      // the bin-only early return below — otherwise a bin with a tray and no
      // lid would silently lose its tray. Same secondary-feature contract:
      // a build failure degrades, a cancellation aborts.
      let slideTrayMesh: SlideTrayMeshData | null = null;
      try {
        slideTrayMesh = generateSlideTray(params, signal);
      } catch (e) {
        if (isAbortError(e)) throw e;

        console.warn('[BinGen] Slide-tray generation failed; skipping tray:', e);
      }

      // A companion PART, so the same secondary-feature contract as the lid and
      // the tray. Resolved before the bin-only early return, or a bin with feet
      // and no lid would silently lose them.
      let detachableFeetMesh: MeshData | null = null;
      try {
        detachableFeetMesh = generateDetachableFeetMesh(params, onProgress);
      } catch (e) {
        if (isAbortError(e)) throw e;

        console.warn('[BinGen] Detachable feet failed; skipping feet:', e);
      }

      // The knife rest is a companion block beside the bin, not a lid part, so
      // it too is resolved before the bin-only early return.
      let knifeRestMesh: MeshData | null = null;
      try {
        knifeRestMesh = generateKnifeRest(params, onProgress, false, signal);
      } catch (e) {
        if (isAbortError(e)) throw e;

        console.warn('[BinGen] Knife rest generation failed; skipping rest:', e);
      }

      let slantSupportMesh: MeshData | null = null;
      try {
        slantSupportMesh = generateSlantSupport(params, onProgress, false, signal);
      } catch (e) {
        if (isAbortError(e)) throw e;

        console.warn('[BinGen] Slant support generation failed; skipping support:', e);
      }

      // Lid generation failed (or is disabled) → bin-only. The label plates
      // and the text warnings below are about the bin, not the lid, so they
      // wrap both branches: a lidless bin must still preview its plates.
      let result: MeshData = {
        ...binMesh,
        ...(lidMesh ? { lidMesh } : {}),
        ...(slideTrayMesh ? { slideTrayMesh } : {}),
        ...(detachableFeetMesh ? { detachableFeetMesh } : {}),
        ...(knifeRestMesh ? { knifeRestMesh } : {}),
        ...(slantSupportMesh ? { slantSupportMesh } : {}),
      };
      // Separate stack-grid baseplate (glue-on companion). Same secondary-
      // feature contract as the lid: a build failure degrades to lid+bin, but
      // a cancellation still aborts the whole request. Skipped without a lid:
      // the baseplate is the lid's companion, and emitting it alone would
      // leave a lone baseplate with no lid.
      if (lidMesh) {
        try {
          const stackPlateMesh = generateStackPlate(params, signal);
          if (stackPlateMesh) result = { ...result, stackPlateMesh };
        } catch (e) {
          if (isAbortError(e)) throw e;

          console.warn('[BinGen] Stack-plate generation failed; skipping baseplate:', e);
        }
      }
      return {
        ...withTypeStem(
          withLabelTextOverflow(
            wantPlates ? withLabelPlates(result, params, signal) : result,
            params
          ),
          params
        ),
        ...floorTextReport(params),
      };
    },
    requestId,
    'BinGen',
    false
  );
}

/**
 * Attach swappable label-plate preview meshes.
 *
 * Same secondary-feature contract as the lid: plates are a preview nicety, so a
 * build failure degrades to the bin without them, but a cancellation still
 * aborts the whole request.
 */
function withLabelPlates(result: MeshData, params: BinParams, signal?: AbortSignal): MeshData {
  try {
    const labelPlates = generateLabelPlates(params, signal);
    return labelPlates ? { ...result, labelPlates } : result;
  } catch (e) {
    if (isAbortError(e)) throw e;

    console.warn('[BinGen] Label plate preview failed; skipping plates:', e);
    return result;
  }
}

/**
 * Attach the list of captions this build dropped for want of room.
 *
 * Unconditional, unlike the plate preview: a blank tab is the same surprise
 * whether or not the caller asked for plate meshes. Best-effort — a reporting
 * failure must never cost the user their mesh.
 */
function withLabelTextOverflow(result: MeshData, params: BinParams): MeshData {
  try {
    const labelTextOverflow = planLabelTextOverflow(params);
    return labelTextOverflow.length > 0 ? { ...result, labelTextOverflow } : result;
  } catch (e) {
    if (isAbortError(e)) throw e;

    console.warn('[BinGen] Label text fit check failed; skipping overflow report:', e);
    return result;
  }
}

/**
 * Attach the finest stem. Separate from the overflow report because the two
 * answer different questions about the same captions: whether they render at
 * all, and whether what renders will resolve on a nozzle. Best-effort for the
 * same reason: a reporting failure must never cost the user their mesh.
 */
function withTypeStem(result: MeshData, params: BinParams): MeshData {
  try {
    const typeStem = planTypeStem(params);
    return typeStem ? { ...result, typeStem } : result;
  } catch (e) {
    if (isAbortError(e)) throw e;

    console.warn('[BinGen] Type stem check failed; skipping the report:', e);
    return result;
  }
}

export function handleGenerateBaseplate(message: GenerateBaseplateMessage): Promise<void> {
  return runPreview(message.payload.requestId, () => buildBaseplatePreview(message));
}

function buildBaseplatePreview(message: GenerateBaseplateMessage): void {
  const { params, requestId } = message.payload;
  runGeneration(
    // Baseplate generation does not use the pipeline / PerfCollector path
    // (it has its own internal flow), so the collector here just stays empty
    // and produces a snapshot with only the totalMs filled in. The PerfOverlay
    // gracefully renders an empty per-stage breakdown.
    (signal) =>
      generateBaseplate(
        params,
        (stage, progress) => {
          if (getActiveRequestId() !== requestId) return;
          reportProgress(requestId, stage as 'base' | 'shell' | 'features' | 'merge', progress);
        },
        false,
        signal,
        // Full-quality preview (draft=false): run the underside lightweight floor
        // cut so the preview matches the exported STL (the hollowed material
        // "past the magnets" is visible when orbiting to the underside). Costs
        // ~⅓ more on magnet grids, but the mesh LRU caches it after the first
        // build. Baseplates have no separate procedural draft, so there's no pop.
        false
      ),
    requestId,
    'BaseplateGen',
    true
  );
}

export function handleGenerateBaseplateMargin(
  message: GenerateBaseplateMarginMessage
): Promise<void> {
  const { params, margin, requestId } = message.payload;
  // Rails are small and synchronous; `params` carries the full plate context so
  // the rail's over-tile pockets align with the body grid.
  return runPreview(requestId, () =>
    runGeneration(
      () => generateMargin(params, margin, false),
      requestId,
      'BaseplateMarginGen',
      true
    )
  );
}
