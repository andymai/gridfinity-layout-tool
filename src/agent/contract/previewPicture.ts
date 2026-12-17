import { z } from 'zod';

/**
 * The app door's look at the bin designer's 3D preview as the reader sees it.
 * The picture's bytes go to the model with their own question only; a turn
 * keeps the hash and the size that this data holds.
 */
export const SEE_PREVIEW = 'see_preview';

export const PICTURE_MAX_EDGE_PX = 1024;
export const PICTURE_MAX_BYTES = 300_000;
export const PICTURES_PER_QUESTION = 2;

export const seePreviewInput = z.object({}).strict();

const edge = z.number().int().min(1).max(PICTURE_MAX_EDGE_PX);

export const seePreviewData = z.discriminatedUnion('outcome', [
  z.object({ outcome: z.literal('noDesign') }).strict(),
  z.object({ outcome: z.literal('notShown') }).strict(),
  z.object({ outcome: z.literal('previewing') }).strict(),
  z.object({ outcome: z.literal('limit') }).strict(),
  z
    .object({
      outcome: z.literal('shown'),
      design: z.string().max(100),
      sha256: z.string().regex(/^[0-9a-f]{64}$/),
      width: edge,
      height: edge,
    })
    .strict(),
]);
export type SeePreviewData = z.infer<typeof seePreviewData>;
export type ShownPreview = Extract<SeePreviewData, { outcome: 'shown' }>;

/** What the browser takes for see_preview: the data, and the JPEG, base64, that a `shown` result names. */
export interface PreviewShot {
  readonly data: SeePreviewData;
  readonly picture?: string;
}

const quote = (text: string): string => JSON.stringify(text);

/**
 * The text beside the picture. With `sent` false, the model reads it in place
 * of a picture that went with an earlier question.
 */
export function formatSeePreview(data: SeePreviewData, sent: boolean): string {
  switch (data.outcome) {
    case 'noDesign':
      return 'No bin design is open in the bin designer, so there is no preview to see.';
    case 'notShown':
      return 'The bin designer shows no 3D preview right now, so the app took no picture. Do not guess what it looks like.';
    case 'previewing':
      return 'The bin designer shows a proposed change in place of the design right now, so the app took no picture. Call see_preview again after the reader applies the change or ends its preview.';
    case 'limit':
      return `The app sends at most ${PICTURES_PER_QUESTION} pictures each question, so it took no picture. Answer from the pictures and reads that you have.`;
    case 'shown':
      return sent
        ? `The picture shows the 3D preview of the design ${quote(data.design)} as the reader sees it now, from the reader's camera, ${data.width} × ${data.height} px. It shows what the preview draws, not measurements: take sizes from read_my_design.`
        : `[A picture of the 3D preview of the design ${quote(data.design)}, ${data.width} × ${data.height} px. The model saw it only while it answered the question that it was taken for. Call see_preview again to see the preview now.]`;
  }
}

export const SEE_PREVIEW_DECLINED =
  'The reader chose not to share a picture of the preview. Do not ask for it again in this answer.';

export const SEE_PREVIEW_UNAVAILABLE =
  'The app could not take a picture of the preview in this browser. Do not guess what it looks like.';
