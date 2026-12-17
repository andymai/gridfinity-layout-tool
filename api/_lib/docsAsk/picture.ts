import { createHash } from 'crypto';
import { z } from 'zod';
import {
  PICTURE_MAX_BYTES,
  PICTURE_MAX_EDGE_PX,
  PICTURES_PER_QUESTION,
  jpegSize,
} from '../agent/index.js';

export const MAX_PICTURE_BASE64_CHARS = 4 * Math.ceil(PICTURE_MAX_BYTES / 3);

/** A picture that a browser tool took, which each resume of its turn carries again. */
export const pictureSchema = z
  .object({
    callId: z.string().max(200),
    mediaType: z.literal('image/jpeg'),
    data: z
      .string()
      .max(MAX_PICTURE_BASE64_CHARS)
      .regex(/^[A-Za-z0-9+/]*={0,2}$/),
  })
  .strict();
export type PictureInput = z.infer<typeof pictureSchema>;

export const picturesField = z.array(pictureSchema).max(PICTURES_PER_QUESTION).optional();

/** What a result names of its picture, and what the server reads from the bytes. */
export interface PictureNote {
  readonly sha256: string;
  readonly width: number;
  readonly height: number;
}

/** The hash and size of a JPEG at most PICTURE_MAX_BYTES and PICTURE_MAX_EDGE_PX, or null. */
export function readPicture(data: string): PictureNote | null {
  if (data.length === 0 || data.length % 4 !== 0) return null;
  const bytes = Buffer.from(data, 'base64');
  if (bytes.length > PICTURE_MAX_BYTES) return null;
  const size = jpegSize(bytes);
  if (size === null || size.width > PICTURE_MAX_EDGE_PX || size.height > PICTURE_MAX_EDGE_PX)
    return null;
  return {
    sha256: createHash('sha256').update(bytes).digest('hex'),
    width: size.width,
    height: size.height,
  };
}

/** The bytes match the note that their result signed. */
export function picturesMatch(data: string, note: PictureNote): boolean {
  const read = readPicture(data);
  return (
    read !== null &&
    read.sha256 === note.sha256 &&
    read.width === note.width &&
    read.height === note.height
  );
}

/** The pictures by call id, or null when one call carries two. */
export function picturesById(
  pictures: readonly PictureInput[] | undefined
): ReadonlyMap<string, string> | null {
  const out = new Map<string, string>();
  for (const picture of pictures ?? []) {
    if (out.has(picture.callId)) return null;
    out.set(picture.callId, picture.data);
  }
  return out;
}
