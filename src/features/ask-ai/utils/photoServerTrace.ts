import type { ReadPhotoOutlinesData } from '@/agent/contract';
import { sharpenOnServer } from '@/shared/scanReview/scanFlow';
import { serverTraces, warmServerTrace } from '@/shared/scanReview/serverTrace';
import {
  activeRest,
  aiTraceOn,
  checkServerTraceDoor,
  useServerTrace,
} from '@/shared/scanReview/serverTraceConsent';
import { detectReference } from '@/shared/scanTrace';
import type { ImageDataLike, SceneTrace, SceneTraceOptions } from '@/shared/scanTrace';

// Long enough for a server that starts cold.
const SERVER_LIMIT_MS = 45_000;

export interface Sharpened {
  readonly scene: SceneTrace | null;
  readonly server?: ReadPhotoOutlinesData['server'];
}

/** A token refused for a rest saves the rest, and then the server did not fail: it rests. */
function failed(device: SceneTrace | null): Sharpened {
  return activeRest() === null ? { scene: device, server: 'failed' } : { scene: device };
}

/** Starts the GPU server while the device traces. Its token stays for the photo, so the read takes one. */
export function wakeServer(): void {
  if (aiTraceOn()) return;
  if (useServerTrace.getState().answer === 'allowed') void warmServerTrace();
}

/**
 * The scene as the GPU trace server draws it, when the reader's standing answer allows each
 * tool photo. A yes to one photo of a scan does not count: it was for that photo. A photo
 * that left the chat, which `gone` reports, does not go to the server.
 */
export async function sharpened(
  canvas: HTMLCanvasElement,
  image: ImageDataLike,
  device: SceneTrace | null,
  options: SceneTraceOptions,
  gone?: AbortSignal
): Promise<Sharpened> {
  // The AI trace runs on a click in the scan window, and a question to Ask AI is no such click.
  if (aiTraceOn()) return { scene: device };
  const { answer } = useServerTrace.getState();
  // While the server rests, the model must not offer it or report it failed.
  if (answer === 'declined' || !(await checkServerTraceDoor()) || activeRest() !== null) {
    return { scene: device };
  }
  const reference = device ? device.reference : detectReference(image, options);
  if (!serverTraces(reference)) return { scene: device };
  if (answer === null) return { scene: device, server: 'unasked' };
  if (gone?.aborted) return { scene: device };
  const limit = new AbortController();
  const stop = (): void => limit.abort();
  const timer = setTimeout(stop, SERVER_LIMIT_MS);
  gone?.addEventListener('abort', stop);
  try {
    const scene = await sharpenOnServer(
      { canvas, image, hints: device?.shapes ?? [], reference, foundByItself: true, options },
      undefined,
      limit.signal
    );
    if (scene === null) return failed(device);
    return scene === 'none' ? { scene: device, server: 'noTool' } : { scene, server: 'used' };
  } catch {
    return failed(device);
  } finally {
    clearTimeout(timer);
    gone?.removeEventListener('abort', stop);
  }
}
