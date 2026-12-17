import { readPhotoOutlinesInput } from '@/agent/contract';
import type { AskPhoto, BrowserCall, PreparedCall } from '@/agent/client/session';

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
