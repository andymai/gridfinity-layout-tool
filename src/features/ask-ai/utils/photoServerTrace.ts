import type { ReadPhotoOutlinesData } from '@/agent/contract';
import { sharpenForQuestion } from '@/shared/scanReview/scanFlow';
import {
  aiTraceOn,
  checkServerTraceDoor,
  traceAnswer,
} from '@/shared/scanReview/serverTraceConsent';
import { detectReference } from '@/shared/scanTrace';
import type { ImageDataLike, SceneTrace, SceneTraceOptions } from '@/shared/scanTrace';

// Past the server's own limit for the model, so an answer that it sends still arrives.
const MODEL_LIMIT_MS = 65_000;

export interface Sharpened {
  readonly scene: SceneTrace | null;
  readonly server?: ReadPhotoOutlinesData['server'];
  /** `server` tells of the AI model, and not of the GPU server. */
  readonly by?: 'model';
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
 * The scene as an AI model draws it for the question in `question`, when the AI trace is on.
 * A photo that left the chat, which `gone` reports, is not sent.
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
  return { scene: device };
}
