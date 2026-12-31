import type { AskPhoto, Exchange } from '@/agent/client/session';
import { downscalePhoto } from '@/shared/photo';
import { toBase64 } from '@/shared/photo/base64';
import { hasHeicName, heicToJpeg, looksLikeHeic } from '@/shared/scanTrace/heic';

export { toBase64 };

/** The photo as it went to the model, for when the picked file does not open again. */
export const sentFile = (photo: AskPhoto): Blob =>
  new Blob([Uint8Array.from(atob(photo.data), (char) => char.charCodeAt(0))], {
    type: 'image/jpeg',
  });

const originals = new WeakMap<AskPhoto, Blob>();

export const originalOf = (photo: AskPhoto): Blob | undefined => originals.get(photo);

/** By id, since a condensed chat keeps the question of a waiting change behind newer ones. */
export function newestPhoto(exchanges: readonly Exchange[]): AskPhoto | null {
  let newest: Exchange | undefined;
  for (const exchange of exchanges) {
    if (exchange.photo !== undefined && exchange.id > (newest?.id ?? -1)) newest = exchange;
  }
  return newest?.photo ?? null;
}

export async function readyPhoto(file: Blob): Promise<AskPhoto | 'unreadable' | 'tooLarge'> {
  const named = file instanceof File && hasHeicName(file.name);
  if (!file.type.startsWith('image/') && !named) return 'unreadable';
  let source = file;
  let result = await downscalePhoto(file);
  if (!result.ok && result.error.code === 'UNREADABLE' && (await looksLikeHeic(file))) {
    const jpeg = await heicToJpeg(file);
    if (jpeg === null) return 'unreadable';
    source = jpeg;
    result = await downscalePhoto(jpeg);
  }
  if (!result.ok) return result.error.code === 'TOO_LARGE' ? 'tooLarge' : 'unreadable';
  const { bytes, width, height } = result.value;
  const photo: AskPhoto = { data: toBase64(bytes), width, height };
  originals.set(photo, source);
  return photo;
}
