import { readPhotoOutlinesInput } from '@/agent/contract';
import { seePhotoInput } from '@/agent/contract/photoPicture';
import type { SeePhotoData } from '@/agent/contract/photoPicture';
import { PICTURE_MAX_BYTES, PICTURE_MAX_EDGE_PX } from '@/agent/contract/previewPicture';
import type { AskPhoto, BrowserCall, PreparedCall } from '@/agent/client/session';
import { downscalePhoto } from '@/shared/photo';
import { originalOf, sentFile, toBase64 } from './askAiPhoto';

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

const FAILED: PhotoLook = { data: { outcome: 'failed' } };

async function pictureOf(file: Blob): Promise<PhotoLook> {
  const small = await downscalePhoto(file, PICTURE_LIMITS);
  if (!small.ok) return FAILED;
  const { bytes, sha256, width, height } = small.value;
  return { data: { outcome: 'shown', sha256, width, height }, picture: toBase64(bytes) };
}

async function lookAt(photo: AskPhoto): Promise<PhotoLook> {
  const original = originalOf(photo);
  const look = original === undefined ? FAILED : await pictureOf(original).catch(() => FAILED);
  return look === FAILED ? pictureOf(sentFile(photo)) : look;
}

// Each look starts from the file at its full size, which is slow to decode on a phone.
const looks = new WeakMap<AskPhoto, Promise<PhotoLook>>();

function lookOnce(photo: AskPhoto): Promise<PhotoLook> {
  const kept = looks.get(photo);
  if (kept !== undefined) return kept;
  const started = lookAt(photo)
    .catch(() => FAILED)
    .then((look) => {
      if (look === FAILED) looks.delete(photo);
      return look;
    });
  looks.set(photo, started);
  return started;
}

async function lookFor(call: BrowserCall, photo: AskPhoto | null): Promise<PhotoLook> {
  if (!seePhotoInput.safeParse(call.input).success) return FAILED;
  return photo === null ? { data: { outcome: 'noPhoto' } } : lookOnce(photo);
}

/**
 * see_photo: the yes to photos covers the later questions of their chat, so no card asks again. A
 * failure goes back with no card too.
 */
export async function preparePhotoLook(
  call: BrowserCall,
  photo: AskPhoto | null
): Promise<PreparedCall> {
  const { data, picture } = await lookFor(call, photo);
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
