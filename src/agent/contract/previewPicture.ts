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

/** The views that the app draws from a fixed camera framed on the whole bin. */
export const PREVIEW_VIEWS = ['top', 'front', 'side', 'iso', 'underside'] as const;
export type PreviewView = (typeof PREVIEW_VIEWS)[number];

export const seePreviewInput = z
  .object({
    view: z
      .enum(PREVIEW_VIEWS)
      .optional()
      .describe(
        "A view from a fixed camera framed on the whole bin: top, front, side (from the right), iso (the front right corner, from above) or underside. The reader's own view does not move. Leave it out for the view as the reader sees it."
      ),
  })
  .strict();

const edge = z.number().int().min(1).max(PICTURE_MAX_EDGE_PX);

export const seePreviewData = z.discriminatedUnion('outcome', [
  z.object({ outcome: z.literal('noDesign') }).strict(),
  z.object({ outcome: z.literal('notShown') }).strict(),
  z.object({ outcome: z.literal('previewing') }).strict(),
  z.object({ outcome: z.literal('limit') }).strict(),
  z.object({ outcome: z.literal('noView') }).strict(),
  z
    .object({
      outcome: z.literal('shown'),
      /** Absent for the view as the reader sees it. */
      view: z.enum(PREVIEW_VIEWS).optional(),
      /** A build of a later change, or the exact build after a draft, had not landed. */
      building: z.literal(true).optional(),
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

const FROM: Readonly<Record<PreviewView, string>> = {
  top: 'the top',
  front: 'the front',
  side: 'the right side',
  iso: 'the front right corner, above',
  underside: 'below',
};

// The camera turns over the front edge: x stays to the right, so the front comes out on top.
const UNDERSIDE =
  ' The front of the bin is at the top of the picture, its left side is on the left, and text on the floor reads mirrored.';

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
    case 'noView':
      return 'This device takes only the view as the reader sees it, so the app took no picture. Call see_preview without view.';
    case 'shown': {
      const size = `${data.width} × ${data.height} px`;
      const seen =
        data.view === undefined
          ? `as the reader sees it now, from the reader's camera, ${size}`
          : `from ${FROM[data.view]}, framed on the whole bin, ${size}.${data.view === 'underside' ? UNDERSIDE : ''} The reader's own view did not move`;
      const building =
        data.building === true
          ? ' A build of the design was still running, so the picture can show the bin before its last change, or a rough draft of it.'
          : '';
      return sent
        ? `The picture shows the 3D preview of the design ${quote(data.design)} ${seen}.${building} It shows what the preview draws, not measurements: take sizes from read_my_design.`
        : `[A picture of the 3D preview of the design ${quote(data.design)}${data.view === undefined ? '' : ` from ${FROM[data.view]}`}, ${size}. The model saw it only while it answered the question that it was taken for. Call see_preview again to see the preview now.]`;
    }
  }
}

export const SEE_PREVIEW_DECLINED =
  'The reader chose not to share a picture of the preview. Do not ask for it again in this answer.';

export const SEE_PREVIEW_UNAVAILABLE =
  'The app could not take a picture of the preview in this browser. Do not guess what it looks like.';
