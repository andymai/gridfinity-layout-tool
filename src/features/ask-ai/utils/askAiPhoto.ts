import type { AskPhoto, Exchange } from '@/agent/client/session';
import { downscalePhoto } from '@/shared/photo';

// String.fromCharCode takes the bytes as arguments, and an engine caps how many.
const CHUNK = 0x8000;

export function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let at = 0; at < bytes.length; at += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(at, at + CHUNK));
  }
  return btoa(binary);
}

/** The photo as it went to the model, for when the picked file does not open again. */
export const sentFile = (photo: AskPhoto): Blob =>
  new Blob([Uint8Array.from(atob(photo.data), (char) => char.charCodeAt(0))], {
    type: 'image/jpeg',
  });

const originals = new WeakMap<AskPhoto, Blob>();

/** The file as the reader picked it, which the page keeps in memory for a trace at its full size. */
export const originalOf = (photo: AskPhoto): Blob | undefined => originals.get(photo);

/** By id, since a condensed chat keeps the question of a waiting change behind newer ones. */
export function newestPhoto(exchanges: readonly Exchange[]): AskPhoto | null {
  let newest: Exchange | undefined;
  for (const exchange of exchanges) {
    if (exchange.photo !== undefined && exchange.id > (newest?.id ?? -1)) newest = exchange;
  }
  return newest?.photo ?? null;
}

/** A picked or pasted file, scaled and stripped of its metadata on this device, or why it cannot go. */
export async function readyPhoto(file: Blob): Promise<AskPhoto | 'unreadable' | 'tooLarge'> {
  if (!file.type.startsWith('image/')) return 'unreadable';
  const result = await downscalePhoto(file);
  if (!result.ok) return result.error.code === 'TOO_LARGE' ? 'tooLarge' : 'unreadable';
  const { bytes, width, height } = result.value;
  const photo: AskPhoto = { data: toBase64(bytes), width, height };
  originals.set(photo, file);
  return photo;
}
