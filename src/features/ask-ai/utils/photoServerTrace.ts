import type { ReadPhotoOutlinesData } from '@/agent/contract';
import { sharpenForQuestion, sharpenOnServer } from '@/shared/scanReview/scanFlow';
import { serverTraces, warmServerTrace } from '@/shared/scanReview/serverTrace';
import {
  activeRest,
  aiTraceOn,
  checkServerTraceDoor,
  traceAnswer,
  useServerTrace,
} from '@/shared/scanReview/serverTraceConsent';
import { detectReference } from '@/shared/scanTrace';
import type { ImageDataLike, SceneTrace, SceneTraceOptions } from '@/shared/scanTrace';

// Long enough for a server that starts cold.
const SERVER_LIMIT_MS = 45_000;
// Past the server's own limit for the model, so an answer that it sends still arrives.
const MODEL_LIMIT_MS = 65_000;

export interface Sharpened {
  readonly scene: SceneTrace | null;
  readonly server?: ReadPhotoOutlinesData['server'];
  /** `server` tells of the AI model, and not of the GPU server. */
  readonly by?: 'model';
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

/** The photo of the question that waits, in base64, with the server's ticket to trace it. */
export interface QuestionPhoto {
  readonly photo: string;
  readonly ticket: unknown;
}

/**
 * The scene as an AI model draws it, for a reader whose standing answer is Always. The trace
 * is part of the question that the photo came with: without that question's ticket, as after
 * a reload, the device's trace stands.
 */
async function byModel(
  ask: Parameters<typeof sharpenForQuestion>[0],
  device: SceneTrace | null,
  question: QuestionPhoto | undefined,
  gone?: AbortSignal
): Promise<Sharpened> {
  if (question === undefined || traceAnswer() === 'declined' || gone?.aborted) {
    return { scene: device };
  }
  if (!(await checkServerTraceDoor())) return { scene: device };
  // Read after the wait: the reader can say Never, or change the Labs switch, while the site answers.
  if (!aiTraceOn()) return { scene: device };
  const answer = traceAnswer();
  if (answer === null) return { scene: device, server: 'unasked', by: 'model' };
  if (answer !== 'allowed' || gone?.aborted) return { scene: device };
  const limit = new AbortController();
  const stop = (): void => limit.abort();
  const timer = setTimeout(stop, MODEL_LIMIT_MS);
  gone?.addEventListener('abort', stop);
  try {
    const scene = await sharpenForQuestion(ask, question, limit.signal);
    if (scene === 'resting' || scene === 'used') return { scene: device };
    if (scene === null) return { scene: device, server: 'failed', by: 'model' };
    return scene === 'none'
      ? { scene: device, server: 'noTool', by: 'model' }
      : { scene, server: 'used', by: 'model' };
  } catch {
    return { scene: device, server: 'failed', by: 'model' };
  } finally {
    clearTimeout(timer);
    gone?.removeEventListener('abort', stop);
  }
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
  gone?: AbortSignal,
  question?: QuestionPhoto
): Promise<Sharpened> {
  if (aiTraceOn()) {
    const reference = device ? device.reference : detectReference(image, options);
    const ask = {
      canvas,
      image,
      hints: device?.shapes ?? [],
      reference,
      foundByItself: true,
      options,
    };
    return byModel(ask, device, question, gone);
  }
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
