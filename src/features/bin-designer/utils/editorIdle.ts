/**
 * Whether the designer is building its preview, for background renders that
 * share its generation bridge: a new bridge request cancels the one before it.
 * A design preview that is building counts too.
 */

import { useDesignerStore } from '@/features/bin-designer/store/designer';
import {
  previewBuilding,
  useDesignPreviewStore,
} from '@/features/bin-designer/store/designPreview';

/**
 * A background render's outcome when the editor or a design preview kept the
 * bridge from it. The design itself is fine, so the caller asks again.
 */
export const PREEMPTED_BY_EDITOR = Symbol('preempted by the editor');

export function editorBuilding(): boolean {
  return useDesignerStore.getState().generation.status === 'generating' || previewBuilding();
}

/**
 * True once the designer is not building its preview; false when `signal`
 * aborts or `maxWaitMs` passes first. A caller that gets false must not send
 * a build: it would cancel the editor's. The bound covers a status left at
 * `generating`, which would otherwise hold every render queued behind it.
 */
export function untilEditorIdle(signal?: AbortSignal, maxWaitMs = 15_000): Promise<boolean> {
  if (!editorBuilding()) return Promise.resolve(true);
  if (signal?.aborted) return Promise.resolve(false);
  return new Promise((resolve) => {
    const finish = (idle: boolean) => {
      stopLive();
      stopPreview();
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      resolve(idle);
    };
    const onAbort = () => finish(false);
    const check = () => {
      if (!editorBuilding()) finish(true);
    };
    const stopLive = useDesignerStore.subscribe(check);
    const stopPreview = useDesignPreviewStore.subscribe(check);
    const timer = setTimeout(() => finish(false), maxWaitMs);
    signal?.addEventListener('abort', onAbort);
  });
}
