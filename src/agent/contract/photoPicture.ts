import { z } from 'zod';
import { PICTURES_PER_QUESTION, PICTURE_MAX_EDGE_PX } from './previewPicture';

/**
 * The app door's second look at the newest photo of the chat, which went to the
 * model with its own question only. It shares the picture caps of see_preview.
 */
export const SEE_PHOTO = 'see_photo';

export const seePhotoInput = z.object({}).strict();

const edge = z.number().int().min(1).max(PICTURE_MAX_EDGE_PX);

export const seePhotoData = z.discriminatedUnion('outcome', [
  z.object({ outcome: z.literal('noPhoto') }).strict(),
  z.object({ outcome: z.literal('limit') }).strict(),
  z.object({ outcome: z.literal('failed') }).strict(),
  z
    .object({
      outcome: z.literal('shown'),
      sha256: z.string().regex(/^[0-9a-f]{64}$/),
      width: edge,
      height: edge,
    })
    .strict(),
]);
export type SeePhotoData = z.infer<typeof seePhotoData>;

export const SEE_PHOTO_UNAVAILABLE =
  'The app could not send the photo again in this browser. Do not guess what it shows. Ask the reader to send it again.';

/** With `sent` false, the model reads the text in place of a picture that went with an earlier question. */
export function formatSeePhoto(data: SeePhotoData, sent: boolean): string {
  switch (data.outcome) {
    case 'noPhoto':
      return 'This page holds no photo of this chat, for example after a reload, so there is no picture. Ask the reader to send the photo again.';
    case 'limit':
      return `The app sends at most ${PICTURES_PER_QUESTION} pictures each question, so it sent no photo. Answer from the pictures and reads that you have.`;
    case 'failed':
      return SEE_PHOTO_UNAVAILABLE;
    case 'shown': {
      const size = `${data.width} × ${data.height} px`;
      return sent
        ? `The picture is the newest photo that the reader sent in this chat, ${size}. It can be smaller than when you first saw it. It shows no measurements: take sizes from read_photo_outlines.`
        : `[The newest photo of the chat, ${size}, sent again. The model saw it only while it answered this question. Call see_photo again to see it.]`;
    }
  }
}
