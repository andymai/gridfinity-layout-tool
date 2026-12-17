import { PICTURES_PER_QUESTION } from '@/agent/contract/previewPicture';
import type { CallResult, PreparedCall } from './sessionTypes';

interface HeldPicture {
  readonly callId: string;
  readonly data: string;
}

/** The pictures of each exchange's turn, which every resume of that turn sends again. */
export type HeldPictures = Map<number, HeldPicture[]>;

/**
 * Holds the picture of each read that the reader shared. A read past the cap of
 * its question goes back as `limit`, without its picture, as the server refuses more.
 */
export function takePictures(
  held: HeldPictures,
  exchange: number,
  calls: readonly PreparedCall[],
  results: readonly CallResult[]
): CallResult[] {
  const kept = held.get(exchange) ?? [];
  held.set(exchange, kept);
  return results.map((result) => {
    const picture = calls.find((call) => call.id === result.callId)?.picture;
    if (picture === undefined || result.status !== 'shared') return result;
    if (kept.length >= PICTURES_PER_QUESTION) return { ...result, data: { outcome: 'limit' } };
    kept.push({ callId: result.callId, data: picture });
    return result;
  });
}

/** The turn's pictures as a resume carries them. */
export function picturesField(held: readonly HeldPicture[] | undefined) {
  return held === undefined || held.length === 0
    ? {}
    : { pictures: held.map(({ callId, data }) => ({ callId, mediaType: 'image/jpeg', data })) };
}
