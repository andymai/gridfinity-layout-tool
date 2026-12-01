import { createHash } from 'node:crypto';
import { describe, it, expect } from 'vitest';
import { isErr, isOk } from '@/core/result';
import {
  downscalePhotoWith,
  photoDrawPlan,
  PHOTO_MAX_BYTES,
  PHOTO_MAX_EDGE_PX,
  type DrawPlan,
  type PhotoBitmap,
  type PhotoPlatform,
} from './downscalePhoto';
import { hasJpegMetadata, jpegOrientation, withJpegOrientation } from './jpegMetadata';
import {
  commentSegment,
  containsText,
  jpegFile,
  jpegMarkers,
  phoneExifSegment,
  pngFile,
} from './testing/photoFixtures';

type Grid = string[][];

/** The upright picture, 3 wide and 2 tall, every pixel its own name. */
const UPRIGHT: Grid = [
  ['a', 'b', 'c'],
  ['d', 'e', 'f'],
];

const mirrorX = (g: Grid): Grid => g.map((row) => [...row].reverse());
const mirrorY = (g: Grid): Grid => [...g].reverse();
const transpose = (g: Grid): Grid => g[0].map((_, x) => g.map((row) => row[x]));
const clockwise = (g: Grid): Grid => mirrorX(transpose(g));
const counterClockwise = (g: Grid): Grid => mirrorY(transpose(g));

/**
 * How a camera stores the upright picture under each EXIF orientation: the
 * turn a viewer undoes. Built from the EXIF definitions, not from the code.
 */
const STORED: Record<number, (g: Grid) => Grid> = {
  1: (g) => g,
  2: mirrorX,
  3: (g) => mirrorX(mirrorY(g)),
  4: mirrorY,
  5: transpose,
  6: counterClockwise,
  7: (g) => mirrorX(mirrorY(transpose(g))),
  8: clockwise,
};

/** `stored` drawn through the plan's transform, pixel centre by pixel centre. */
function draw(stored: Grid, plan: DrawPlan): Grid {
  const [a, b, c, d, e, f] = plan.matrix;
  const out: Grid = Array.from({ length: plan.height }, () =>
    new Array<string>(plan.width).fill('')
  );
  stored.forEach((row, y) =>
    row.forEach((name, x) => {
      const px = x + 0.5;
      const py = y + 0.5;
      out[Math.floor(b * px + d * py + f)][Math.floor(a * px + c * py + e)] = name;
    })
  );
  return out;
}

describe('photoDrawPlan', () => {
  it.each([1, 2, 3, 4, 5, 6, 7, 8])('turns orientation %i back upright', (o) => {
    const stored = STORED[o](UPRIGHT);
    const plan = photoDrawPlan(stored[0].length, stored.length, o, 100);
    expect(draw(stored, plan)).toEqual(UPRIGHT);
  });

  it('scales the long edge down to the limit and never up', () => {
    expect(photoDrawPlan(4032, 3024, 1, PHOTO_MAX_EDGE_PX)).toMatchObject({
      width: 1568,
      height: 1176,
    });
    expect(photoDrawPlan(4032, 3024, 6, PHOTO_MAX_EDGE_PX)).toMatchObject({
      width: 1176,
      height: 1568,
      drawWidth: 1568,
      drawHeight: 1176,
    });
    expect(photoDrawPlan(800, 600, 1, PHOTO_MAX_EDGE_PX)).toMatchObject({
      width: 800,
      height: 600,
    });
  });
});

interface Bitmap extends PhotoBitmap {
  closed: boolean;
}

/** Width and height from a JPEG's frame header or a PNG's IHDR. */
function sizeOf(bytes: Uint8Array): { width: number; height: number } | null {
  if (bytes[0] === 0x89 && bytes[1] === 0x50) {
    const view = new DataView(bytes.buffer, bytes.byteOffset);
    return { width: view.getUint32(16), height: view.getUint32(20) };
  }
  for (let i = 2; i + 8 < bytes.length; i++) {
    if (bytes[i] === 0xff && bytes[i + 1] === 0xc0) {
      return {
        height: (bytes[i + 5] << 8) | bytes[i + 6],
        width: (bytes[i + 7] << 8) | bytes[i + 8],
      };
    }
  }
  return null;
}

/**
 * The browser's part, played by a decoder that reads a real file's size, and
 * an encoder whose output shrinks with the quality, as a JPEG encoder's does,
 * and carries an EXIF segment and a comment of its own.
 */
function platform(options: {
  turnsUpright: boolean;
  bytesAt: (q: number, pixels: number) => number;
}) {
  const plans: DrawPlan[] = [];
  const qualities: number[] = [];
  const bitmaps: Bitmap[] = [];
  const stand: PhotoPlatform<Bitmap> = {
    decode: async (photo) => {
      const size = sizeOf(new Uint8Array(await photo.arrayBuffer()));
      if (!size) return null;
      const bitmap: Bitmap = {
        ...size,
        closed: false,
        close() {
          bitmap.closed = true;
        },
      };
      bitmaps.push(bitmap);
      return bitmap;
    },
    decodeTurnsUpright: async () => options.turnsUpright,
    render: (_bitmap, plan) => {
      plans.push(plan);
      return {
        encode: async (quality) => {
          qualities.push(quality);
          const filler = Math.max(0, options.bytesAt(quality, plan.width * plan.height));
          const encoded = jpegFile(plan.width, plan.height, [
            phoneExifSegment(1),
            commentSegment('encoder'),
          ]);
          const out = new Uint8Array(encoded.length + filler);
          out.set(encoded.subarray(0, encoded.length - 2));
          out.set([0xff, 0xd9], out.length - 2);
          return out;
        },
      };
    },
  };
  return { stand, plans, qualities, bitmaps };
}

const blob = (bytes: Uint8Array, type: string) => new Blob([bytes as BlobPart], { type });

const phonePhoto = (orientation: number) =>
  blob(jpegFile(4032, 3024, [phoneExifSegment(orientation)]), 'image/jpeg');

const small = () => 200_000;

describe('downscalePhotoWith', () => {
  it('turns a phone photo upright, scales it down and drops its metadata', async () => {
    const { stand, plans, bitmaps } = platform({ turnsUpright: false, bytesAt: small });
    const result = await downscalePhotoWith(phonePhoto(6), stand);
    if (!isOk(result)) throw new Error(result.error.code);
    const photo = result.value;
    expect(plans).toHaveLength(1);
    expect(plans[0]).toEqual(photoDrawPlan(4032, 3024, 6, PHOTO_MAX_EDGE_PX));
    expect(photo).toMatchObject({ width: 1176, height: 1568, quality: 0.9 });
    expect(photo.size).toBe(photo.bytes.length);
    expect(jpegMarkers(photo.bytes)[0]).toBe(0xe0);
    expect(hasJpegMetadata(photo.bytes)).toBe(false);
    expect(containsText(photo.bytes, 'Phone')).toBe(false);
    expect(jpegOrientation(photo.bytes)).toBe(1);
    expect(bitmaps.every((b) => b.closed)).toBe(true);
  });

  it('keeps a full-size photo within limits given for it, with its metadata dropped', async () => {
    const { stand, plans } = platform({ turnsUpright: false, bytesAt: small });
    const result = await downscalePhotoWith(phonePhoto(6), stand, {
      maxEdge: 4096,
      maxBytes: 25_000_000,
    });
    if (!isOk(result)) throw new Error(result.error.code);
    expect(plans[0]).toEqual(photoDrawPlan(4032, 3024, 6, 4096));
    expect(result.value).toMatchObject({ width: 3024, height: 4032 });
    expect(hasJpegMetadata(result.value.bytes)).toBe(false);
  });

  it('leaves the turn to a browser that already made it', async () => {
    const { stand, plans } = platform({ turnsUpright: true, bytesAt: small });
    const result = await downscalePhotoWith(phonePhoto(6), stand);
    expect(isOk(result)).toBe(true);
    expect(plans[0]).toEqual(photoDrawPlan(4032, 3024, 1, PHOTO_MAX_EDGE_PX));
  });

  it('takes a PNG as it is, with no turn', async () => {
    const { stand, plans } = platform({ turnsUpright: false, bytesAt: small });
    const png = pngFile(2000, 400, (x, y) => [x % 256, y % 256, 90]);
    const result = await downscalePhotoWith(blob(png, 'image/png'), stand);
    if (!isOk(result)) throw new Error(result.error.code);
    expect(plans[0]).toEqual(photoDrawPlan(2000, 400, 1, PHOTO_MAX_EDGE_PX));
    expect(result.value).toMatchObject({ width: 1568, height: 314 });
  });

  it('steps the quality down until the photo is under the size limit', async () => {
    // As large as a busy 1568 px photo at high quality.
    const bytesAt = (q: number, pixels: number) => Math.round(pixels * q * 0.9);
    const { stand, qualities } = platform({ turnsUpright: false, bytesAt });
    const result = await downscalePhotoWith(phonePhoto(1), stand);
    if (!isOk(result)) throw new Error(result.error.code);
    // At 0.9 the picture and its headers come to just over the limit.
    expect(qualities).toEqual([0.9, 0.8]);
    expect(result.value.quality).toBe(0.8);
    expect(result.value.size).toBeLessThan(PHOTO_MAX_BYTES);
  });

  it('makes the photo smaller when no quality is low enough', async () => {
    const bytesAt = (_q: number, pixels: number) => pixels;
    const { stand, plans } = platform({ turnsUpright: false, bytesAt });
    const result = await downscalePhotoWith(phonePhoto(1), stand);
    if (!isOk(result)) throw new Error(result.error.code);
    expect(plans.length).toBeGreaterThan(1);
    expect(result.value.width).toBeLessThan(1568);
    expect(result.value.size).toBeLessThan(PHOTO_MAX_BYTES);
  });

  it('tries the smallest size before it gives up', async () => {
    // Fits only at a long edge of 320 px, which the quarter steps from 1568 skip.
    const bytesAt = (_q: number, pixels: number) => (pixels > 320 * 240 ? PHOTO_MAX_BYTES : 0);
    const { stand, plans } = platform({ turnsUpright: false, bytesAt });
    const result = await downscalePhotoWith(phonePhoto(1), stand);
    if (!isOk(result)) throw new Error(result.error.code);
    expect(result.value).toMatchObject({ width: 320, height: 240 });
    expect(plans.at(-1)).toMatchObject({ width: 320, height: 240 });
  });

  it('gives the SHA-256 of the bytes it returns', async () => {
    const { stand } = platform({ turnsUpright: false, bytesAt: small });
    const result = await downscalePhotoWith(phonePhoto(3), stand);
    if (!isOk(result)) throw new Error(result.error.code);
    const expected = createHash('sha256').update(result.value.bytes).digest('hex');
    expect(result.value.sha256).toBe(expected);
    expect(result.value.sha256).toMatch(/^[0-9a-f]{64}$/);
  });

  it('refuses a file whose bytes cannot be read, as one that went away on disk', async () => {
    const { stand } = platform({ turnsUpright: false, bytesAt: small });
    const gone = blob(jpegFile(16, 16), 'image/jpeg');
    gone.arrayBuffer = () => Promise.reject(new DOMException('gone', 'NotReadableError'));
    const result = await downscalePhotoWith(gone, stand);
    expect(isErr(result) && result.error.code).toBe('UNREADABLE');
  });

  it('refuses a file it cannot read, and one no size gets under the limit', async () => {
    const { stand } = platform({ turnsUpright: false, bytesAt: small });
    const garbage = await downscalePhotoWith(blob(new Uint8Array([1, 2, 3]), 'image/jpeg'), stand);
    expect(isErr(garbage) && garbage.error.code).toBe('UNREADABLE');

    const { stand: huge, bitmaps } = platform({
      turnsUpright: false,
      bytesAt: () => PHOTO_MAX_BYTES,
    });
    const tooLarge = await downscalePhotoWith(phonePhoto(1), huge);
    expect(isErr(tooLarge) && tooLarge.error.code).toBe('TOO_LARGE');
    expect(bitmaps.every((b) => b.closed)).toBe(true);
  });

  it('reads the orientation the probe writes, as the browser probe needs', () => {
    const probe = withJpegOrientation(jpegFile(2, 1), 6);
    expect(probe && jpegOrientation(probe)).toBe(6);
  });
});
