import { createHash } from 'crypto';
import type Anthropic from '@anthropic-ai/sdk';
import { z } from 'zod';
import { PHOTO_MAX_BYTES, PHOTO_MAX_EDGE_PX, jpegSize } from '../agent/index.js';

const MAX_BASE64_CHARS = 4 * Math.ceil(PHOTO_MAX_BYTES / 3);
// The API prices an image by its pixels: about width × height / 750 tokens.
const PIXELS_PER_TOKEN = 750;

/** A photo as an ask or a resume of its turn carries it: the JPEG, base64. */
export const photoSchema = z
  .object({
    mediaType: z.literal('image/jpeg'),
    data: z
      .string()
      .max(MAX_BASE64_CHARS)
      .regex(/^[A-Za-z0-9+/]*={0,2}$/),
  })
  .strict();
export type PhotoInput = z.infer<typeof photoSchema>;

/** What a signed turn and a pending envelope keep of a photo: its hash and its size, never its bytes. */
export const photoNoteSchema = z
  .object({
    sha256: z.string().regex(/^[0-9a-f]{64}$/),
    width: z.number().int().min(1).max(PHOTO_MAX_EDGE_PX),
    height: z.number().int().min(1).max(PHOTO_MAX_EDGE_PX),
  })
  .strict();
export type PhotoNote = z.infer<typeof photoNoteSchema>;

/** A photo enters a hash as an array, so its key order cannot change the hash. */
export const signedPhoto = (photo: PhotoNote) => ({
  photo: [photo.sha256, photo.width, photo.height],
});

/** The note alone, without the bytes of a sent photo. */
export const noteOf = ({ sha256, width, height }: PhotoNote): PhotoNote => ({
  sha256,
  width,
  height,
});

/** A photo that the server checked, with its bytes for this request only. */
export interface SentPhoto extends PhotoNote {
  readonly data: string;
}

/**
 * The photo's hash and size, read from its decoded bytes, or null when it is
 * not a JPEG at most PHOTO_MAX_BYTES with each side at most the edge cap.
 */
export function readPhoto(photo: PhotoInput): SentPhoto | null {
  if (photo.data.length === 0 || photo.data.length % 4 !== 0) return null;
  const bytes = Buffer.from(photo.data, 'base64');
  if (bytes.length > PHOTO_MAX_BYTES) return null;
  const size = jpegSize(bytes);
  if (size === null || size.width > PHOTO_MAX_EDGE_PX || size.height > PHOTO_MAX_EDGE_PX)
    return null;
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  return { sha256, width: size.width, height: size.height, data: photo.data };
}

/**
 * The photo that a resume sent again, checked against the hash that its
 * envelope signed: undefined for a turn with none, null when it does not fit.
 */
export function resumedPhoto(
  input: PhotoInput | undefined,
  signed: PhotoNote | undefined
): SentPhoto | null | undefined {
  const photo = input && readPhoto(input);
  return photo === null || photo?.sha256 !== signed?.sha256 ? null : photo;
}

export const photoTokens = (size: { readonly width: number; readonly height: number }): number =>
  Math.ceil((size.width * size.height) / PIXELS_PER_TOKEN);

/** The most that one photo the server takes can cost. */
export const MAX_PHOTO_TOKENS = photoTokens({
  width: PHOTO_MAX_EDGE_PX,
  height: PHOTO_MAX_EDGE_PX,
});

/** What a later turn reads in place of the photo, which went to the model with its own question only. */
export const photoNoteText = (size: { readonly width: number; readonly height: number }): string =>
  `[The reader sent a photo, ${size.width} × ${size.height} px, with this question. The model saw it only while it answered this question. see_photo shows the newest photo of the chat again.]`;

// The model sees a photo with its own question only. Later turns read its note.
export function questionContent(
  question: string,
  photo?: PhotoNote | SentPhoto
): string | Anthropic.Beta.BetaContentBlockParam[] {
  if (photo === undefined) return question;
  if (!('data' in photo)) return `${question}\n\n${photoNoteText(photo)}`;
  return [
    { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: photo.data } },
    { type: 'text', text: question },
  ];
}
