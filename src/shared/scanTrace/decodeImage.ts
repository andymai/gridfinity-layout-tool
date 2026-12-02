/**
 * Browser glue: decode an image Blob into a downscaled canvas (the ML
 * segmenter's image source) and read its RGBA pixels for the pure tracer.
 *
 * Downscales large phone photos first — a 12 MP capture is far more resolution
 * than silhouette tracing needs, and downscaling keeps both segmentation and
 * the pure pipeline fast on a phone. Browser-only (canvas + createImageBitmap),
 * so it is not unit-tested in node; the pure tracer is.
 */

import { heicToJpeg, looksLikeHeic } from './heic';
import type { ImageDataLike } from './types';

const DEFAULT_MAX_DIM = 1280;

export interface DecodedPhoto {
  /** The photo as given, or a JPEG of it when this browser cannot open a HEIC photo. */
  readonly blob: Blob;
  /** As decoded, EXIF orientation applied, before the downscale. */
  readonly width: number;
  readonly height: number;
}

const decoded = new WeakMap<HTMLCanvasElement, DecodedPhoto>();

/**
 * The photo `canvas` was decoded from, so a later step can send the original
 * rather than the downscaled copy every other step reads.
 */
export function decodedPhoto(canvas: HTMLCanvasElement): DecodedPhoto | undefined {
  return decoded.get(canvas);
}

/**
 * Decode a Blob into a downscaled canvas. The canvas doubles as the ML
 * segmenter's image source and the backing for `imageDataFromCanvas`, so the
 * photo is decoded and scaled exactly once per capture.
 */
export async function decodeImageToCanvas(
  photo: Blob,
  maxDim: number = DEFAULT_MAX_DIM
): Promise<HTMLCanvasElement> {
  let blob = photo;
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(photo, { imageOrientation: 'from-image' });
  } catch (error) {
    const jpeg = (await looksLikeHeic(photo)) ? await heicToJpeg(photo) : null;
    if (!jpeg) throw error;
    blob = jpeg;
    bitmap = await createImageBitmap(jpeg, { imageOrientation: 'from-image' });
  }
  try {
    const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context unavailable');

    ctx.drawImage(bitmap, 0, 0, width, height);
    decoded.set(canvas, { blob, width: bitmap.width, height: bitmap.height });
    return canvas;
  } finally {
    bitmap.close();
  }
}

/** Read RGBA pixels out of a canvas for the pure tracer/card pipeline. */
export function imageDataFromCanvas(canvas: HTMLCanvasElement): ImageDataLike {
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable');
  const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  return { width: canvas.width, height: canvas.height, data: imageData.data };
}
