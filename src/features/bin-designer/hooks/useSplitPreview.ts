/**
 * Drives split bin piece mesh generation for the 3D preview.
 *
 * Two paths feed the same `splitPieceMeshes` slot, arbitrated by a monotonic
 * token so the most recent edit always wins:
 *
 * 1. **Draft (Manifold)** — fires immediately on each edit via the separate
 *    Manifold preview bridge (~7× faster than occt-wasm), so the split pieces
 *    appear in a few hundred ms instead of waiting for the full exact pipeline.
 * 2. **Exact (occt-wasm)** — runs after the main bin generation completes, so
 *    the worker's cached solid matches the current params, and supersedes the
 *    draft. Distributes pieces across the worker pool when available.
 *
 * A draft is dropped if a newer edit has started (`token !== genToken`) or the
 * exact result for its edit already landed (`token <= finalizedToken`). The
 * exact result records its token as finalized so a slow draft can't clobber it.
 *
 * Clears meshes when the bin no longer needs splitting.
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useDesignerStore } from '@/features/bin-designer/store';
import { useSettingsStore } from '@/core/store/settings';
import { binSplitChunkUnits } from '@/shared/utils/binSplitFit';
import { resolveSplitMode } from '@/shared/utils/splitFootCells';
import {
  getActiveBridge,
  workerPoolManager,
  bridgeManager,
  createDraftSkipGate,
} from '@/shared/generation/bridge';
import type { GenerationBridge } from '@/shared/generation/bridge';
import { useLayoutPrintBed } from './useLayoutPrintBed';
import { computeSplitInputs, setLiveExactSplit, toMeshEntries } from '../utils/splitPieces';
import { markLiveSplitBuild } from '../utils/bridgeLease';

export function useSplitPreview(): void {
  const { generationStatus, epoch, meshRestores, params } = useDesignerStore(
    useShallow((s) => ({
      generationStatus: s.generation.status,
      epoch: s.generation.epoch,
      meshRestores: s.generation.meshRestores,
      params: s.params,
    }))
  );

  const nozzleSizeMm = useSettingsStore((s) => s.settings.printSettings.nozzleSizeMm);
  const appSplitMode = useSettingsStore((s) => s.settings.splitMode);
  const splitMode = resolveSplitMode(params.splitMode, appSplitMode);
  const { printBedSize, printBedDepth } = useLayoutPrintBed();

  // Reads the bin's own grid unit rather than defaultGridUnitMm from settings,
  // which may be stale, and charges its overhang against the bed. Memoized on
  // its primitive inputs so it's stable across renders — otherwise a fresh
  // object each render would re-run the effects (and re-dispatch split work)
  // below.
  const maxGrid = useMemo(
    () => binSplitChunkUnits(params, printBedSize, printBedDepth),
    [printBedSize, printBedDepth, params]
  );
  const needsSplit = params.width > maxGrid.width || params.depth > maxGrid.depth;

  // Monotonic per-EDIT token, bumped only when params/maxGrid change (below) —
  // never by draft dispatch or bridge readiness. Both the draft and exact paths
  // read the current edit's token, so a draft that arrives after the exact
  // result for the SAME edit (token <= finalizedToken) is dropped rather than
  // downgrading the preview. finalizedToken is the highest token whose EXACT
  // result has been applied.
  const genTokenRef = useRef(0);
  const finalizedTokenRef = useRef(0);
  const prevStatusRef = useRef(generationStatus);
  const prevNeedsSplitRef = useRef(needsSplit);
  const prevEpochRef = useRef(epoch);
  const prevRestoresRef = useRef(meshRestores);
  const prevSplitModeRef = useRef(splitMode);
  const previewBridgeRef = useRef<GenerationBridge | null>(null);
  // Shared with useGeneration's bin draft: returns the current skip threshold
  // (FAST_EXACT_SKIP_MS, tightened to BURST_EXACT_SKIP_MS mid-scrub). Read
  // `.current` inside the effect, never during render.
  const draftSkipGateRef = useRef(createDraftSkipGate());
  // Flips true once the Manifold bridge is acquired so the draft effect re-runs
  // and dispatches a draft for the current params (the bridge usually resolves
  // after the first render, so the initial edit would otherwise miss its draft).
  const [previewReady, setPreviewReady] = useState(false);

  // Acquire the Manifold draft-preview bridge (null when the flag is off or the
  // kernel fails to load — never fatal; the exact path still runs).
  useEffect(() => {
    let acquired = false;
    let cancelled = false;
    void bridgeManager
      .acquirePreview()
      .then((preview) => {
        if (cancelled) {
          if (preview) bridgeManager.releasePreview();
          return;
        }
        if (!preview) return;
        previewBridgeRef.current = preview;
        acquired = true;
        setPreviewReady(true);
      })
      .catch(() => {
        // Draft preview unavailable; exact-only split proceeds.
      });
    return () => {
      cancelled = true;
      previewBridgeRef.current = null;
      setPreviewReady(false);
      if (acquired) bridgeManager.releasePreview();
    };
  }, []);

  // Bump the per-edit token whenever the edit identity changes. Declared before
  // the draft/exact effects so they read the already-incremented token on the
  // same render. The draft effect also re-runs on previewReady (late bridge
  // acquire) WITHOUT bumping, so a draft for an already-finalized edit is
  // correctly dropped instead of overwriting the exact result.
  useEffect(() => {
    genTokenRef.current += 1;
  }, [params, maxGrid, splitMode]);

  // Draft path: render a fast Manifold split on the leading edge of each edit,
  // without waiting for the exact main generation to finish.
  useEffect(() => {
    if (!needsSplit || (params.base.rimFillet && !params.base.stackingLip)) return;
    const preview = previewBridgeRef.current;
    if (!preview || preview.isDestroyed) return;

    // Read (don't bump) the current edit's token. Skip entirely if the exact
    // result for this edit already landed — a late draft must not downgrade it.
    const token = genTokenRef.current;
    if (token <= finalizedTokenRef.current) return;
    const { cutPlanesX, cutPlanesY, splitConnectorConfig } = computeSplitInputs(
      params,
      maxGrid,
      nozzleSizeMm,
      appSplitMode
    );

    const dispatchDraft = (): void => {
      // The draft bridge's split slot is shared with a proposal's draft cut.
      const endLiveSplit = markLiveSplitBuild();
      void preview
        .generateSplitPreview(params, cutPlanesX, cutPlanesY, { splitConnectorConfig })
        .then((result) => {
          // Dropped if a newer edit started or this edit's exact result landed.
          if (token !== genTokenRef.current || token <= finalizedTokenRef.current) return;
          setLiveExactSplit(null);
          useDesignerStore.getState().setSplitPieceMeshes(toMeshEntries(result, params));
        })
        .catch(() => {
          // Draft failure is non-fatal — the exact path still runs.
        })
        .finally(endLiveSplit);
    };

    // Skip the draft when the exact pipeline is predicted to finish faster than
    // the gate's threshold — a draft replaced almost immediately is just
    // flicker, and the threshold tightens during a scrub (see draftPolicy).
    // The estimate covers the exact bin build; the split cut runs on top, so the
    // true exact-split time is at least this. Split bins exceed the print bed
    // (large), so in practice this rarely skips — matching the bin draft's
    // behavior for consistency. null (no history / worker busy mid-generation /
    // timeout) means slow, so the draft proceeds.
    const { skipBelowMs } = draftSkipGateRef.current();
    const exact = getActiveBridge();
    if (exact && !exact.isDestroyed) {
      void exact.estimateGenerate(params).then((predictedMs) => {
        if (predictedMs !== null && predictedMs < skipBelowMs) return;
        if (token !== genTokenRef.current || token <= finalizedTokenRef.current) return;
        dispatchDraft();
      });
    } else {
      dispatchDraft();
    }
  }, [needsSplit, params, maxGrid, previewReady, nozzleSizeMm, appSplitMode]);

  // Exact path: runs after the main bin generation finishes so the worker's
  // cached solid matches the current params, then supersedes the draft.
  useEffect(() => {
    const prevStatus = prevStatusRef.current;
    prevStatusRef.current = generationStatus;
    const neededSplit = prevNeedsSplitRef.current;
    prevNeedsSplitRef.current = needsSplit;
    const prevEpoch = prevEpochRef.current;
    prevEpochRef.current = epoch;
    const restored = prevRestoresRef.current !== meshRestores;
    prevRestoresRef.current = meshRestores;
    const modeChanged = prevSplitModeRef.current !== splitMode;
    prevSplitModeRef.current = splitMode;

    if (!needsSplit) {
      const current = useDesignerStore.getState().ui.splitPieceMeshes;
      if (current.length > 0) {
        useDesignerStore.getState().setSplitPieceMeshes([]);
      }
      setLiveExactSplit(null);
      return;
    }

    // On first load, 'idle' → 'complete' counts as a valid transition.
    const justCompleted =
      generationStatus === 'complete' && (prevStatus === 'generating' || prevStatus === 'idle');
    // Turning the design's split switch back on, a larger print bed, or a new
    // split mode (the app's included) leaves the body as it was, and undo can
    // bring one back: no generation completes, so the cut starts here. An edit
    // that bumped the epoch waits for its rebuild instead.
    const cutsCompleteBody =
      generationStatus === 'complete' &&
      (!neededSplit || modeChanged || restored) &&
      epoch === prevEpoch;

    if (!justCompleted && !cutsCompleteBody) return;

    const bridge = getActiveBridge();
    if (!bridge) return;
    const endLiveSplit = markLiveSplitBuild();

    // Read the current edit's token (bumped by the edit effect above, shared
    // with the draft). On success we finalize it so a slow draft for this edit
    // is dropped; if a newer edit arrives mid-flight, token !== genToken drops
    // this stale exact.
    const token = genTokenRef.current;
    const { cutPlanesX, cutPlanesY, totalPieceCount, splitConnectorConfig } = computeSplitInputs(
      params,
      maxGrid,
      nozzleSizeMm,
      appSplitMode
    );

    // Try to acquire the pool for parallel generation, fall back to single bridge.
    // acquire() is ref-counted so the pool stays alive for the duration of the operation.
    let usingPool = false;
    const resultPromise = workerPoolManager
      .acquire()
      .then((pool) => {
        if (pool.size <= 1) {
          workerPoolManager.release();
          return bridge.generateSplitPreview(params, cutPlanesX, cutPlanesY, {
            splitConnectorConfig,
          });
        }
        usingPool = true;
        return pool.generateSplitPreview(params, cutPlanesX, cutPlanesY, totalPieceCount, {
          splitConnectorConfig,
        });
      })
      .catch(() =>
        // Pool unavailable — fall back to single bridge
        bridge.generateSplitPreview(params, cutPlanesX, cutPlanesY, {
          splitConnectorConfig,
        })
      );

    resultPromise
      .then((result) => {
        if (token !== genTokenRef.current) return;
        finalizedTokenRef.current = token;
        useDesignerStore.getState().setSplitPieceMeshes(toMeshEntries(result, params));
        setLiveExactSplit(params);
      })
      .catch(() => {
        // Silently ignore errors (e.g., superseded requests)
      })
      .finally(() => {
        if (usingPool) workerPoolManager.release();
        endLiveSplit();
      });
  }, [
    needsSplit,
    generationStatus,
    epoch,
    meshRestores,
    params,
    maxGrid,
    nozzleSizeMm,
    appSplitMode,
    splitMode,
  ]);
}
