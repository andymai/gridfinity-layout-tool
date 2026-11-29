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

const FRAME_DELAY_MS = 150;

/**
 * Resolves when a thumbnail may capture the plate: settled, the layout's own,
 * and still so after a frame delay that lets the renderer draw it. A preview
 * that starts during the delay sends it back to waiting, and nothing async
 * runs between this check and the capture that follows it.
 */
export async function waitForPlateCapture(isCancelled: () => boolean): Promise<void> {
  for (;;) {
    await waitForPlateSettled(isCancelled);
    if (isCancelled()) return;
    await new Promise((resolve) => setTimeout(resolve, FRAME_DELAY_MS));
    if (isCancelled()) return;
    const { previewParams, generation } = useBaseplatePageStore.getState();
    const settled = generation.status === 'complete' || generation.status === 'error';
    if (previewParams === null && settled) return;
  }
}
