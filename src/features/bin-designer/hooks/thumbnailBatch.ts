/**
 * The drawing half of `useBackgroundThumbnailRegen`. It needs the designer store
 * and the generation bridge, so startup code must only `import()` it.
 */

import { isOk } from '@/core/result';
import { bridgeManager, computeGenerationTimeoutMs } from '@/shared/generation/bridge';
import { loadDesign, updateDesignThumbnail } from '../storage/DesignerStorage';
import { registerDesign } from '../store/customBinRegistry';
import type { SavedDesign } from '../types';
import { editorBuilding, PREEMPTED_BY_EDITOR } from '../utils/editorIdle';
import { toBuildable } from '../utils/storableParams';
import { regenerateThumbnail } from '../utils/thumbnailRegenerator';
import { needsRegen, scheduleIdle, waitUntil } from './useBackgroundThumbnailRegen';
import { updateThumbnailCache } from './useDesignThumbnail';
import { readPreviewColor } from './usePreviewColor';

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

interface BatchResult {
  readonly total: number;
  readonly regenerated: number;
  readonly failed: number;
}

/** Lowest time limit first, so a slow design holds up no other. */
function inBuildOrder(designs: readonly SavedDesign[]): SavedDesign[] {
  const limitMs = ({ params }: SavedDesign): number => {
    const buildable = params ? toBuildable(params) : null;
    return buildable ? computeGenerationTimeoutMs(buildable) : 0;
  };
  return designs
    .map((design) => ({ design, limitMs: limitMs(design) }))
    .toSorted((a, b) => a.limitMs - b.limitMs)
    .map(({ design }) => design);
}

/**
 * Run one regeneration pass over `designs`, yielding back to the event loop
 * between each item and respecting `signal`.
 */
export async function runThumbnailBatch(
  designs: readonly SavedDesign[],
  signal: AbortSignal
): Promise<BatchResult> {
  let regenerated = 0;
  let failed = 0;

  // Acquire the bridge once for the whole batch; release in finally.
  await bridgeManager.acquire();
  try {
    const queue = inBuildOrder(designs);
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
