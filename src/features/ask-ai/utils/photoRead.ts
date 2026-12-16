import { readPhotoOutlinesInput } from '@/agent/contract';
import type { AskPhoto, BrowserCall, PreparedCall } from '@/agent/client/session';

export async function preparePhotoRead(
  call: BrowserCall,
  photo: AskPhoto | null,
  gone?: (photo: AskPhoto) => AbortSignal
): Promise<PreparedCall | null> {
  const input = readPhotoOutlinesInput.safeParse(call.input);
  if (!input.success) return null;
  const { readPhotoOutlines } = await import('./photoTrace');
  const { known } = input.data;
  const signal = photo === null ? undefined : gone?.(photo);
  const data = await (known === undefined
    ? readPhotoOutlines(photo, signal)
    : readPhotoOutlines(photo, signal, known));
  // The reader sent the photo to Ask AI, so its trace goes with no second question and no card.
  return { id: call.id, title: '', preview: null, data, unavailable: false, settled: data };
}
