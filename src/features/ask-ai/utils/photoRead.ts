import { readPhotoOutlinesInput } from '@/agent/contract';
import { seePhotoInput } from '@/agent/contract/photoPicture';
import type { SeePhotoData } from '@/agent/contract/photoPicture';
import { PICTURE_MAX_BYTES, PICTURE_MAX_EDGE_PX } from '@/agent/contract/previewPicture';
import type { AskPhoto, BrowserCall, PreparedCall } from '@/agent/client/session';
import { downscalePhoto } from '@/shared/photo';
import { originalOf, toBase64 } from './askAiPhoto';

/**
 * Aborts when either signal does. Safari 15 has no AbortSignal.any. The trace
 * can outlive its read, which ends at a time limit, so the listeners stay until
 * one of the signals fires.
 */
function either(first: AbortSignal, second: AbortSignal): AbortSignal {
  const both = new AbortController();
  const abort = (): void => both.abort();
  if (first.aborted || second.aborted) abort();
  first.addEventListener('abort', abort, { once: true });
  second.addEventListener('abort', abort, { once: true });
  return both.signal;
}

/** The trace stops when its photo leaves the chat, and on Stop or a new question. */
export async function preparePhotoRead(
  call: BrowserCall,
  photo: AskPhoto | null,
  gone?: (photo: AskPhoto) => AbortSignal,
  stop?: AbortSignal
): Promise<PreparedCall | null> {
  const input = readPhotoOutlinesInput.safeParse(call.input);
  if (!input.success) return null;
  const { readPhotoOutlines } = await import('./photoTrace');
  const { known } = input.data;
  const left = photo === null ? undefined : gone?.(photo);
  const signal = left && stop ? either(left, stop) : photo === null ? undefined : (left ?? stop);
  const data = await (known === undefined
    ? readPhotoOutlines(photo, signal)
    : readPhotoOutlines(photo, signal, known));
  // The reader sent the photo to Ask AI, so its trace goes with no second question and no card.
  return { id: call.id, title: '', preview: null, data, unavailable: false, settled: data };
}

const PICTURE_LIMITS = { maxEdge: PICTURE_MAX_EDGE_PX, maxBytes: PICTURE_MAX_BYTES };

interface PhotoLook {
  readonly data: SeePhotoData;
  readonly picture?: string;
}

async function lookAt(photo: AskPhoto): Promise<PhotoLook | null> {
  const original = originalOf(photo);
  const small = original && (await downscalePhoto(original, PICTURE_LIMITS));
  if (!small?.ok) return null;
  const { bytes, sha256, width, height } = small.value;
  return { data: { outcome: 'shown', sha256, width, height }, picture: toBase64(bytes) };
}

/** see_photo: the yes to photos covers the later questions of their chat, so no card asks again. */
export async function preparePhotoLook(
  call: BrowserCall,
  photo: AskPhoto | null
): Promise<PreparedCall | null> {
  if (!seePhotoInput.safeParse(call.input).success) return null;
  const look: PhotoLook | null =
    photo === null ? { data: { outcome: 'noPhoto' } } : await lookAt(photo);
  if (look === null) return null;
  const { data, picture } = look;
  return {
    id: call.id,
    title: '',
    preview: null,
    data,
    unavailable: false,
    settled: data,
    ...(picture === undefined ? {} : { picture }),
  };
}
