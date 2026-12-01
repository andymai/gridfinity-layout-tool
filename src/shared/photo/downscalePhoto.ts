/**
 * A photo made ready to send: turned upright by its EXIF orientation, scaled
 * to fit its `PhotoLimits` (by default 1568 px on the long edge and under
 * 1.5 MB), and encoded as a JPEG with no metadata left in it, so where and
 * when it was taken never leaves the device. The browser decodes and encodes;
 * everything else is plain code.
 */

import { err, ok, type Result } from '@/core/result';
import { sha256Hex } from '@/shared/generation/sha256';
import {
  jpegOrientation,
  withJpegOrientation,
  withoutJpegMetadata,
  type ExifOrientation,
} from './jpegMetadata';

/** Longest edge, in pixels, a model takes in without scaling the photo itself. */
export const PHOTO_MAX_EDGE_PX = 1568;
/** The encoded photo stays under this many bytes. */
export const PHOTO_MAX_BYTES = 1_500_000;

/** Qualities tried in turn, until one gets the photo under the size limit. */
const QUALITIES = [0.9, 0.8, 0.7, 0.6, 0.5] as const;
/** When no quality does, the long edge shrinks by this much and the qualities run again. */
const SHRINK = 0.75;
/** Shortest long edge, in pixels, worth sending. */
const MIN_EDGE_PX = 320;

export interface PhotoLimits {
  /** Longest edge, in pixels. */
  readonly maxEdge: number;
  /** The encoded photo stays under this many bytes. */
  readonly maxBytes: number;
}

const MODEL_LIMITS: PhotoLimits = { maxEdge: PHOTO_MAX_EDGE_PX, maxBytes: PHOTO_MAX_BYTES };

export interface DownscaledPhoto {
  /** The JPEG, with no EXIF, XMP, IPTC or comment segment. */
  readonly bytes: Uint8Array<ArrayBuffer>;
  readonly size: number;
  /** SHA-256 of `bytes`, as lowercase hex. */
  readonly sha256: string;
  readonly width: number;
  readonly height: number;
  readonly quality: number;
}

export type PhotoError =
  /** The browser cannot decode or encode the file. */
  | { readonly code: 'UNREADABLE' }
  /** No quality or size down to the smallest gets it under the limit. */
  | { readonly code: 'TOO_LARGE' };

/** How a stored picture is drawn: the canvas size, the transform, and the size it is drawn at before the turn. */
export interface DrawPlan {
  readonly width: number;
  readonly height: number;
  /** A canvas transform, `[a, b, c, d, e, f]`. */
  readonly matrix: readonly [number, number, number, number, number, number];
  readonly drawWidth: number;
  readonly drawHeight: number;
}

/**
 * The plan that draws a `width` × `height` stored picture upright and with
 * its long edge at most `maxEdge`. Orientations 5 to 8 swap the sides.
 */
export function photoDrawPlan(
  width: number,
  height: number,
  orientation: number,
  maxEdge: number
): DrawPlan {
  const scale = Math.min(1, maxEdge / Math.max(width, height));
  const w = Math.max(1, Math.round(width * scale));
  const h = Math.max(1, Math.round(height * scale));
  const matrices: Record<number, DrawPlan['matrix']> = {
    2: [-1, 0, 0, 1, w, 0],
    3: [-1, 0, 0, -1, w, h],
    4: [1, 0, 0, -1, 0, h],
    5: [0, 1, 1, 0, 0, 0],
    6: [0, 1, -1, 0, h, 0],
    7: [0, -1, -1, 0, h, w],
    8: [0, -1, 1, 0, 0, w],
  };
  const sideways = orientation >= 5 && orientation <= 8;
  return {
    width: sideways ? h : w,
    height: sideways ? w : h,
    matrix: matrices[orientation] ?? [1, 0, 0, 1, 0, 0],
    drawWidth: w,
    drawHeight: h,
  };
}

export interface PhotoBitmap {
  readonly width: number;
  readonly height: number;
  close(): void;
}

export interface PhotoCanvas {
  /** The canvas as a JPEG at `quality`, or null when the browser cannot encode it. */
  encode(quality: number): Promise<Uint8Array | null>;
}

/** What the browser does for the helper: decode, draw and encode. */
export interface PhotoPlatform<B extends PhotoBitmap> {
  /** The file decoded, or null when it is not a picture the browser reads. */
  decode(photo: Blob): Promise<B | null>;
  /** Whether `decode` already turns a JPEG upright by its EXIF orientation. */
  decodeTurnsUpright(): Promise<boolean>;
  /** The picture drawn to `plan`, or null when the browser gives no canvas to draw on. */
  render(bitmap: B, plan: DrawPlan): PhotoCanvas | null;
}

/** {@link downscalePhoto} on a given platform. */
export async function downscalePhotoWith<B extends PhotoBitmap>(
  photo: Blob,
  platform: PhotoPlatform<B>,
  limits: PhotoLimits = MODEL_LIMITS
): Promise<Result<DownscaledPhoto, PhotoError>> {
  let stored: ExifOrientation;
  try {
    stored = jpegOrientation(new Uint8Array(await photo.arrayBuffer()));
  } catch {
    return err({ code: 'UNREADABLE' });
  }
  const bitmap = await platform.decode(photo);
  if (!bitmap) return err({ code: 'UNREADABLE' });
  try {
    const turn: ExifOrientation =
      stored !== 1 && !(await platform.decodeTurnsUpright()) ? stored : 1;
    const long = Math.max(bitmap.width, bitmap.height);
    const smallest = Math.min(MIN_EDGE_PX, long);
    // Each try a quarter shorter, and the smallest size last of all.
    for (
      let edge = Math.min(limits.maxEdge, long);
      edge > 0;
      edge = edge > smallest ? Math.max(smallest, Math.floor(edge * SHRINK)) : 0
    ) {
      const plan = photoDrawPlan(bitmap.width, bitmap.height, turn, edge);
      const canvas = platform.render(bitmap, plan);
      if (!canvas) return err({ code: 'UNREADABLE' });
      for (const quality of QUALITIES) {
        const encoded = await canvas.encode(quality);
        const bytes = encoded && withoutJpegMetadata(encoded);
        if (!bytes) return err({ code: 'UNREADABLE' });
        if (bytes.length < limits.maxBytes) {
          return ok({
            bytes,
            size: bytes.length,
            sha256: await sha256Hex(bytes),
            width: plan.width,
            height: plan.height,
            quality,
          });
        }
      }
    }
    return err({ code: 'TOO_LARGE' });
  } finally {
    bitmap.close();
  }
}

function canvasJpeg(canvas: HTMLCanvasElement, quality: number): Promise<Uint8Array | null> {
  return new Promise((resolve) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) resolve(null);
        else
          blob.arrayBuffer().then(
            (buffer) => resolve(new Uint8Array(buffer)),
            () => resolve(null)
          );
      },
      'image/jpeg',
      quality
    );
  });
}

function drawn(
  plan: DrawPlan,
  paint: (ctx: CanvasRenderingContext2D) => void
): HTMLCanvasElement | null {
  const canvas = document.createElement('canvas');
  canvas.width = plan.width;
  canvas.height = plan.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.setTransform(...plan.matrix);
  paint(ctx);
  return canvas;
}

/**
 * Whether this browser's decoder turns a JPEG upright by itself: a 2 × 1
 * picture marked to be turned a quarter comes out 1 × 2 if it does.
 */
async function probeDecoder(): Promise<boolean> {
  const canvas = drawn(photoDrawPlan(2, 1, 1, 2), (ctx) => ctx.fillRect(0, 0, 2, 1));
  const jpeg = canvas && (await canvasJpeg(canvas, 0.9));
  const marked = jpeg && withJpegOrientation(jpeg, 6);
  if (!marked) return false;
  try {
    const bitmap = await createImageBitmap(new Blob([marked as BlobPart], { type: 'image/jpeg' }));
    const turned = bitmap.width === 1 && bitmap.height === 2;
    bitmap.close();
    return turned;
  } catch {
    return false;
  }
}

let probe: Promise<boolean> | null = null;

const browserPlatform: PhotoPlatform<ImageBitmap> = {
  decode: async (photo) => {
    try {
      return await createImageBitmap(photo);
    } catch {
      return null;
    }
  },
  decodeTurnsUpright: () => (probe ??= probeDecoder()),
  render: (bitmap, plan) => {
    const canvas = drawn(plan, (ctx) =>
      ctx.drawImage(bitmap, 0, 0, plan.drawWidth, plan.drawHeight)
    );
    return canvas && { encode: (quality) => canvasJpeg(canvas, quality) };
  },
};

/**
 * `photo` ready to send: upright, at most {@link PHOTO_MAX_EDGE_PX} on its
 * long edge, a JPEG under {@link PHOTO_MAX_BYTES} with its metadata dropped,
 * and its SHA-256, unless `limits` sets other bounds. Browser only.
 */
export function downscalePhoto(
  photo: Blob,
  limits: PhotoLimits = MODEL_LIMITS
): Promise<Result<DownscaledPhoto, PhotoError>> {
  return downscalePhotoWith(photo, browserPlatform, limits);
}
