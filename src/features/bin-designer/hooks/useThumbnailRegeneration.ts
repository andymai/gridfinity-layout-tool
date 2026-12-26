/**
 * Hook to lazily regenerate thumbnails for designs that are missing or outdated.
 *
 * When the design list dialog is open, scans loaded designs for those with
 * `thumbnail === null` or `thumbnailVersion < THUMBNAIL_VERSION`, and regenerates
 * them one at a time using an offscreen Three.js renderer. A build in the editor
 * cancels a render, so a design skipped for one goes back to the end of the queue.
 *
 * Updates IndexedDB and the local designs array as each thumbnail completes.
 */

import { abandon } from '@/shared/utils/abandon';
import { useEffect, useRef } from 'react';
import type { SavedDesign } from '../types';
import { THUMBNAIL_VERSION } from '../types';
import { editorBuilding, untilEditorIdle } from '../utils/editorIdle';
import { regenerateThumbnail } from '../utils/thumbnailRegenerator';
import { updateDesignThumbnail } from '../storage/DesignerStorage';
import { registerDesign } from '../store/customBinRegistry';
import { updateThumbnailCache } from './useDesignThumbnail';
import { isOk } from '@/core/result';

/**
 * Lazily regenerate thumbnails for designs that need them.
 *
 * @param designs - Current list of saved designs
 * @param onDesignUpdated - Callback when a design's thumbnail has been regenerated
 */
export function useThumbnailRegeneration(
  designs: readonly SavedDesign[],
  onDesignUpdated: (id: string, thumbnail: string) => void
): void {
  const abortRef = useRef<AbortController | null>(null);
  const processedRef = useRef<Set<string>>(new Set());
  // Use ref to always access the latest callback without re-triggering the effect
  const onDesignUpdatedRef = useRef(onDesignUpdated);
  useEffect(() => {
    onDesignUpdatedRef.current = onDesignUpdated;
  }, [onDesignUpdated]);

  useEffect(() => {
    // Find designs needing thumbnail regeneration
    const needsRegen = designs.filter(
      (d) =>
        (!d.thumbnail || (d.thumbnailVersion ?? 0) < THUMBNAIL_VERSION) &&
        !processedRef.current.has(d.id)
    );

    if (needsRegen.length === 0) return;

    // Cancel any previous run
    abandon(abortRef.current);
    const controller = new AbortController();
    abortRef.current = controller;

    void (async () => {
      const queue = [...needsRegen];
      for (let design = queue.shift(); design; design = queue.shift()) {
        if (controller.signal.aborted) break;
        // Non-bin kinds have no flat `params`; skip thumbnailing for now.
        if (!design.params) continue;
        if (!(await untilEditorIdle(controller.signal))) {
          queue.push(design);
          continue;
        }

        const thumbnail = await regenerateThumbnail(design.params, {
          signal: controller.signal,
        });

        if (!thumbnail) {
          // An editor build that started meanwhile cancelled this render.
          if (editorBuilding()) queue.push(design);
          // Any other failure: skip but don't mark as processed so it can retry
          continue;
        }

        // Persist to IndexedDB
        const result = await updateDesignThumbnail(design.id, thumbnail);

        if (isOk(result)) {
          // Mark as successfully processed
          processedRef.current.add(design.id);

          registerDesign(result.value);

          // Update in-memory thumbnail cache
          updateThumbnailCache(design.id, thumbnail);

          // Notify parent to update local state
          onDesignUpdatedRef.current(design.id, thumbnail);
        }
      }
    })();

    return () => {
      abandon(controller);
    };
  }, [designs]);
}
