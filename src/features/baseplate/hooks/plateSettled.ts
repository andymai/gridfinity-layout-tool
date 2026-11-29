import { useBaseplatePageStore } from '../store/baseplatePageStore';

const POLL_MS = 150;
/** Cap on how long a save waits for the live mesh to settle before capturing. */
const GENERATION_WAIT_MAX_MS = 5000;

/**
 * Resolves once the plate on screen is the layout's own and its mesh has
 * settled (complete or error), so a capture reads the finished geometry. While
 * a preview of proposed settings shows, it waits however long that takes: a
 * thumbnail of settings the reader has not applied would be wrong. After the
 * preview, the timeout captures anyway if the worker is stuck. It ends early
 * when `isCancelled` says so.
 */
export function waitForPlateSettled(isCancelled: () => boolean): Promise<void> {
  return new Promise((resolve) => {
    let start = Date.now();
    let sawPreview = false;
    const check = (): void => {
      if (isCancelled()) return resolve();
      const { previewParams, generation } = useBaseplatePageStore.getState();
      if (previewParams !== null) {
        sawPreview = true;
        start = Date.now();
        setTimeout(check, POLL_MS);
        return;
      }
      // The live build starts on the render after the preview ends; give it that turn.
      if (sawPreview) {
        sawPreview = false;
        setTimeout(check, POLL_MS);
        return;
      }
      if (generation.status === 'complete' || generation.status === 'error') return resolve();
      if (Date.now() - start > GENERATION_WAIT_MAX_MS) return resolve();
      setTimeout(check, POLL_MS);
    };
    check();
  });
}
