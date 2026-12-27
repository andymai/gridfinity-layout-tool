/**
 * Background thumbnail regeneration.
 *
 * Runs one boot-time pass through saved designs and regenerates any missing
 * or outdated thumbnails on idle time. Without this, fresh / imported / version-
 * bumped designs only get their thumbnail on the user's *next* modal open —
 * which is exactly when they notice it's missing. The same pass registers any
 * stored Workshop assembly or imported mesh that has no registry entry, and
 * brings every entry up to its design.
 *
 * Coordination contract:
 *  - **Sync**: signed-in users wait for the sync store to leave `'syncing'`
 *    (and have a `lastSyncedAt`). Anonymous / signed-out users start immediately.
 *  - **Live work**: the shared bridge is single-flight. While the designer or a
 *    design preview builds, the next thumbnail tick yields and resumes when it
 *    ends. A build that takes the bridge from a render sends that design back to
 *    the end of the queue.
 *  - **Saves**: a design can change while it waits or renders, so each try reads
 *    it from storage, which takes a picture only of the params it still holds.
 *  - **Tab hidden**: paused. `requestIdleCallback` already deprioritises hidden
 *    tabs, but the explicit gate avoids weird half-stalled batches.
 *  - **Bridge lifecycle**: acquired once for the whole batch, released at end,
 *    so the bridge stays warm if the user lands in the designer mid-scan.
 *
 * Errors are logged + counted; failed designs aren't marked processed, so the
 * next session retries them.
 */

import { abandon } from '@/shared/utils/abandon';
import { useEffect } from 'react';
import { isErr, isOk } from '@/core/result';
import { createLogger } from '@/core/logger';
import { bridgeManager } from '@/shared/generation/bridge';
import { trackEvent } from '@/shared/analytics/posthog';
import { useSessionStore } from '@/core/sync/session/useSession';
import { useSyncStatusStore } from '@/core/sync/status';
import { listDesigns, loadDesign, updateDesignThumbnail } from '../storage/DesignerStorage';
import { registerDesign, loadRegistry, refreshRegistryEntries } from '../store/customBinRegistry';
import { updateThumbnailCache } from './useDesignThumbnail';
import { readPreviewColor } from './usePreviewColor';
import { editorBuilding, PREEMPTED_BY_EDITOR } from '../utils/editorIdle';
import { THUMBNAIL_VERSION } from '../types';
import type { SavedDesign } from '../types';

const logger = createLogger('ThumbnailRegen');

/**
 * Schedule a callback on the next idle moment. Uses `requestIdleCallback`
 * when available; falls back to `setTimeout(fn, 0)` for older browsers and
 * Node test environments. Returns a cancel function.
 */
function scheduleIdle(callback: () => void): () => void {
  if (typeof window === 'undefined') {
    const id = setTimeout(callback, 0);
    return () => clearTimeout(id);
  }
  if (typeof window.requestIdleCallback === 'function') {
    const id = window.requestIdleCallback(callback);
    // Capture the cancel function by reference so the closure is robust to
    // test-environment polyfills being torn down before React commits the
    // effect cleanup.
    const cancel = window.cancelIdleCallback.bind(window);
    return () => cancel(id);
  }
  const id = window.setTimeout(callback, 0);
  return () => window.clearTimeout(id);
}

/** Wait until the next time `predicate()` returns true, polling on each rAF. */
function waitUntil(predicate: () => boolean, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(signal.reason instanceof Error ? signal.reason : new Error('aborted'));
      return;
    }
    if (predicate()) {
      resolve();
      return;
    }
    const check = (): void => {
      if (signal.aborted) {
        reject(signal.reason instanceof Error ? signal.reason : new Error('aborted'));
        return;
      }
      if (predicate()) {
        resolve();
        return;
      }
      if (typeof window === 'undefined') {
        setTimeout(check, 50);
        return;
      }
      window.requestAnimationFrame(check);
    };
    if (typeof window === 'undefined') {
      setTimeout(check, 50);
      return;
    }
    window.requestAnimationFrame(check);
  });
}

/**
 * Register stored assemblies and imported meshes that have no registry entry.
 * `saveDesign` never registers, so one stored with the designer closed (a sync
 * pull) can lack one: an assembly would read as a parametric bin in the
 * layout, and an imported mesh would be missing from its palette. An existing
 * entry is left exactly as it is, which also makes a second pass a no-op.
 */
function registerUnlistedItems(designs: readonly SavedDesign[]): void {
  const registered = new Set(loadRegistry().map((ref) => ref.id));
  for (const design of designs) {
    if (registered.has(design.id)) continue;
    if (!design.params) registerDesign(design);
  }
}

/** True iff this design needs its thumbnail regenerated. */
function needsRegen(design: SavedDesign): boolean {
  return !design.thumbnail || (design.thumbnailVersion ?? 0) < THUMBNAIL_VERSION;
}

/**
 * Snapshot of all the "may we proceed?" gates. Captured lazily on each tick
 * so the loop doesn't burn CPU between awaits when the user is mid-edit.
 */
interface GateSnapshot {
  readonly tabHidden: boolean;
  readonly generating: boolean;
}

function readGates(): GateSnapshot {
  const tabHidden = typeof document !== 'undefined' && document.visibilityState === 'hidden';
  return { tabHidden, generating: editorBuilding() };
}

/**
 * Wait for sync to settle. For anonymous / signed-out users, resolves
 * immediately. For authenticated users, resolves once the sync store is no
 * longer `'syncing'` AND `lastSyncedAt` is set — meaning the initial pull
 * has completed at least once. Offline / error states also resolve so we
 * still regenerate locally-available designs.
 */
async function waitForSyncSettled(signal: AbortSignal): Promise<void> {
  const sessionStatus = useSessionStore.getState().status;
  if (sessionStatus !== 'authenticated') return;

  await waitUntil(() => {
    const { state, lastSyncedAt } = useSyncStatusStore.getState();
    if (state === 'idle' && lastSyncedAt !== undefined) return true;
    // Offline / error: settle anyway so local-only designs still get thumbs.
    return state === 'offline' || state === 'error';
  }, signal);
}

interface BatchResult {
  readonly total: number;
  readonly regenerated: number;
  readonly failed: number;
}

/**
 * Run one regeneration pass over `designs`, yielding back to the event loop
 * between each item and respecting `signal`.
 */
async function runBatch(
  designs: readonly SavedDesign[],
  signal: AbortSignal
): Promise<BatchResult> {
  // This hook runs at startup, and most visits have no thumbnail to draw.
  const { regenerateThumbnail } = await import('../utils/thumbnailRegenerator');
  let regenerated = 0;
  let failed = 0;

  // Acquire the bridge once for the whole batch; release in finally.
  await bridgeManager.acquire();
  try {
    const queue = [...designs];
    for (let design = queue.shift(); design; design = queue.shift()) {
      if (signal.aborted) break;
      // Non-bin kinds have no flat `params`; skip thumbnailing for now.
      if (!design.params) continue;

      // Pause when the user is actively generating in the designer OR when the
      // tab is hidden. Resume when both clear.
      try {
        await waitUntil(() => {
          const gates = readGates();
          return !gates.generating && !gates.tabHidden;
        }, signal);
      } catch {
        // Aborted while waiting — stop the batch.
        break;
      }

      const loaded = await loadDesign(design.id);
      if (!isOk(loaded)) {
        failed += 1;
        continue;
      }
      const { params } = loaded.value;
      if (!params || !needsRegen(loaded.value)) continue;

      const color = readPreviewColor();
      // `regenerateThumbnail` returns `null` when `signal` aborts mid-flight,
      // so the `if (!thumbnail) continue` arm covers both render failure and
      // mid-batch unmount — no extra abort check needed.
      const thumbnail = await regenerateThumbnail(params, { signal, color });
      if (thumbnail === PREEMPTED_BY_EDITOR) {
        queue.push(design);
        continue;
      }
      if (!thumbnail) {
        failed += 1;
        continue;
      }

      // IndexedDB write is non-cancellable but fast (~ms); finishing it even
      // after abort is harmless — the registered thumbnail just becomes
      // available to the next session.
      const writeResult = await updateDesignThumbnail(design.id, thumbnail, params);
      if (!isOk(writeResult)) {
        failed += 1;
        continue;
      }
      const stored = writeResult.value;
      // Refused: the design was saved again during the render.
      if (needsRegen(stored)) {
        queue.push(design);
        continue;
      }

      regenerated += 1;
      registerDesign(stored);
      updateThumbnailCache(design.id, stored.thumbnail);

      // Yield to the event loop between designs so user input doesn't pile up.
      await new Promise<void>((resolve) => scheduleIdle(resolve));
    }
  } finally {
    bridgeManager.release();
  }

  return { total: designs.length, regenerated, failed };
}

/**
 * Module-scoped one-shot guard. Lives outside React so StrictMode double-
 * mounts and unrelated remounts (different consumer trees) coalesce into a
 * single scan per page load. A pass stopped before its end clears it, so the
 * rest runs when the hook is enabled again. Exported for tests via
 * `__resetForTests`.
 */
let sessionStarted = false;

/**
 * One-shot per session: scan IndexedDB for designs needing thumbnails and
 * regenerate them in the background. Mount in the top-level app shell.
 */
export function useBackgroundThumbnailRegen(
  /**
   * False keeps the pass off, and stops one already running, while another
   * surface needs the generation worker to itself.
   */
  enabled = true
): void {
  useEffect(() => {
    if (!enabled || sessionStarted) return;
    sessionStarted = true;

    const controller = new AbortController();
    let finished = false;

    const start = async (): Promise<void> => {
      try {
        await waitForSyncSettled(controller.signal);

        const listResult = await listDesigns();
        if (!isOk(listResult)) return;

        registerUnlistedItems(listResult.value);
        // An entry from an older app version lacks the facts added since: with
        // no slant facts, the layout reserves no end support for a design that
        // leans.
        const refreshed = refreshRegistryEntries(
          listResult.value.flatMap((d) => (d.params ? [{ id: d.id, params: d.params }] : []))
        );
        if (isErr(refreshed)) {
          logger.warn('Registry refresh failed', { code: refreshed.error.code });
        }

        const stale = listResult.value.filter(needsRegen);
        if (stale.length === 0) return;

        const startedAt = performance.now();
        const summary = await runBatch(stale, controller.signal);
        const elapsedMs = Math.round(performance.now() - startedAt);

        // Skip telemetry if we got cancelled mid-batch (no work attributable
        // to a real "scan completed" event); waitForSyncSettled throws on
        // abort, so reaching here with an aborted signal means runBatch
        // returned a partial summary the user shouldn't see logged.
        if (controller.signal.aborted) return;

        trackEvent('bin_designer_bg_thumbnail_regen', {
          designs_total: summary.total,
          designs_regenerated: summary.regenerated,
          designs_failed: summary.failed,
          total_ms: elapsedMs,
        });
      } catch (error) {
        // An abort only means that the user left or the hook unmounted.
        if (!controller.signal.aborted) logger.warn('Thumbnail pass stopped', { error });
      } finally {
        if (!controller.signal.aborted) finished = true;
      }
    };

    const cancelScheduled = scheduleIdle(() => {
      void start();
    });

    return () => {
      abandon(controller);
      cancelScheduled();
      if (!finished) sessionStarted = false;
    };
  }, [enabled]);
}

/** Test-only: reset the one-shot guard between cases. */
export function __resetForTests(): void {
  sessionStarted = false;
}
