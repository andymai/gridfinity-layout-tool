import { PICTURE_MAX_BYTES, PICTURE_MAX_EDGE_PX } from '@/agent/contract/previewPicture';
import { base64ToBytes } from '@/shared/generation/meshAsset';
import { sha256Hex } from '@/shared/generation/sha256';

const QUALITIES = [0.85, 0.7, 0.5] as const;

export interface Jpeg {
  readonly data: string;
  readonly width: number;
  readonly height: number;
}

const JPEG_PREFIX = 'data:image/jpeg;base64,';

/** The whole canvas at most PICTURE_MAX_EDGE_PX on its longest edge, as base64 JPEG within PICTURE_MAX_BYTES. */
export function jpegOf(source: HTMLCanvasElement): Jpeg | null {
  if (source.width < 1 || source.height < 1) return null;
  const scale = Math.min(1, PICTURE_MAX_EDGE_PX / Math.max(source.width, source.height));
  const width = Math.max(1, Math.round(source.width * scale));
  const height = Math.max(1, Math.round(source.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (context === null) return null;
  context.drawImage(source, 0, 0, width, height);
  for (const quality of QUALITIES) {
    const url = canvas.toDataURL('image/jpeg', quality);
    // A browser that cannot encode JPEG falls back to PNG.
    if (!url.startsWith(JPEG_PREFIX)) return null;
    const data = url.slice(JPEG_PREFIX.length);
    if ((data.length * 3) / 4 <= PICTURE_MAX_BYTES) return { data, width, height };
  }
  return null;
}

/** The hash that a picture's result signs, of the JPEG's bytes. */
export async function jpegHash(data: string): Promise<string> {
  return sha256Hex(new Uint8Array(base64ToBytes(data)));
}
