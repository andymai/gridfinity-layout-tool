import type { ReadPhotoOutlinesData } from '@/agent/contract';
import { sharpenOnServer } from '@/shared/scanReview/scanFlow';
import { serverTraces, warmServerTrace } from '@/shared/scanReview/serverTrace';
import { checkServerTraceDoor, useServerTrace } from '@/shared/scanReview/serverTraceConsent';
import { detectReference } from '@/shared/scanTrace';
import type { ImageDataLike, SceneTrace, SceneTraceOptions } from '@/shared/scanTrace';

// A warm server answers in a few seconds, and one that starts cold in about half a minute.
const SERVER_LIMIT_MS = 45_000;

export interface Sharpened {
  readonly scene: SceneTrace | null;
  readonly server?: ReadPhotoOutlinesData['server'];
}

/** Starts the GPU server while the device traces. Its token stays for the photo, so the read takes one. */
export function wakeServer(): void {
  if (useServerTrace.getState().answer === 'allowed') void warmServerTrace();
}

/**
 * The scene as the GPU trace server draws it, when the reader's standing answer allows each
 * tool photo. A yes to one photo of a scan does not count: it was for that photo.
 */
export async function sharpened(
  canvas: HTMLCanvasElement,
  image: ImageDataLike,
  device: SceneTrace | null,
  options: SceneTraceOptions
): Promise<Sharpened> {
  const { answer } = useServerTrace.getState();
  if (answer === 'declined' || !(await checkServerTraceDoor())) return { scene: device };
  const reference = device ? device.reference : detectReference(image, options);
  if (!serverTraces(reference)) return { scene: device };
  if (answer === null) return { scene: device, server: 'unasked' };
  const limit = new AbortController();
  const timer = setTimeout(() => limit.abort(), SERVER_LIMIT_MS);
  try {
    const scene = await sharpenOnServer(
      { canvas, image, hints: device?.shapes ?? [], reference, foundByItself: true, options },
      undefined,
      limit.signal
    );
    if (scene === null) return { scene: device, server: 'failed' };
    return scene === 'none' ? { scene: device, server: 'noTool' } : { scene, server: 'used' };
  } catch {
    return { scene: device, server: 'failed' };
  } finally {
    clearTimeout(timer);
  }
}
