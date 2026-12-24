import { z } from 'zod';
import { PICTURES_PER_QUESTION, PICTURE_MAX_EDGE_PX } from './previewPicture';

/**
 * The app door's look at the layout planner's grid as the reader sees it. It
 * shares the picture caps of see_preview, and its bytes ride with their own
 * question only, as a preview picture does.
 */
export const SEE_LAYOUT = 'see_layout';

export const seeLayoutInput = z.object({}).strict();

const edge = z.number().int().min(1).max(PICTURE_MAX_EDGE_PX);

export const seeLayoutData = z.discriminatedUnion('outcome', [
  z.object({ outcome: z.literal('noLayout') }).strict(),
  z.object({ outcome: z.literal('notShown') }).strict(),
  z.object({ outcome: z.literal('tooLarge') }).strict(),
  z.object({ outcome: z.literal('limit') }).strict(),
  z
    .object({
      outcome: z.literal('shown'),
      layout: z.string().max(100),
      /** The layer that the grid shows, counted from 1 at the bottom. */
      layer: z
        .object({
          name: z.string().max(100),
          number: z.number().int().min(1),
          count: z.number().int().min(1),
        })
        .strict()
        .optional(),
      /** The bins of the layers below the shown layer show under it, without labels. */
      lowerBins: z.boolean(),
      /** Ghost bins of a proposed change show on the grid. */
      proposed: z.boolean(),
      sha256: z.string().regex(/^[0-9a-f]{64}$/),
      width: edge,
      height: edge,
    })
    .strict(),
]);
export type SeeLayoutData = z.infer<typeof seeLayoutData>;

/** What the browser takes for see_layout: the data, and the JPEG, base64, that a `shown` result names. */
export interface LayoutShot {
  readonly data: SeeLayoutData;
  readonly picture?: string;
}

const quote = (text: string): string => JSON.stringify(text);

export function formatSeeLayout(data: SeeLayoutData, sent: boolean): string {
  switch (data.outcome) {
    case 'noLayout':
      return 'The reader did not ask from the layout planner, so the app took no picture. Use read_my_layout for the open layout.';
    case 'notShown':
      return "The layout grid does not show on the reader's screen, so the app took no picture. Use read_my_layout.";
    case 'tooLarge':
      return 'The grid is too large for a picture, so the app took no picture. Use read_my_layout.';
    case 'limit':
      return `The app sends at most ${PICTURES_PER_QUESTION} pictures each question, so it took no picture. Answer from the pictures and reads that you have.`;
    case 'shown': {
      const size = `${data.width} × ${data.height} px`;
      const { layer } = data;
      const shownLayer =
        layer === undefined || layer.count < 2
          ? ''
          : ` It shows layer ${layer.number} of ${layer.count}, ${quote(layer.name)}, counted from the bottom.`;
      const lower = data.lowerBins
        ? ' The bins of the layers below it show too, without labels.'
        : '';
      const ghosts = data.proposed
        ? ' Ghost bins on it show a proposed change that the reader has not applied.'
        : '';
      return sent
        ? `The picture shows the whole layout grid of ${quote(data.layout)} at the reader's zoom, ${size}, also any part that the reader must scroll to see.${shownLayer}${lower} The front of the drawer is at the bottom, where y is 0. The axis numbers count whole cells from 1 at the bottom left, and "+.5" marks a half cell at an edge. At a small zoom, the grid shows no axis numbers.${ghosts} It shows what the grid draws, not measurements: take positions and sizes from read_my_layout.`
        : `[A picture of the layout grid of ${quote(data.layout)}, ${size}. The model saw it only while it answered the question that it was taken for. Call see_layout again to see the grid now.]`;
    }
  }
}

export const SEE_LAYOUT_DECLINED =
  'The reader chose not to share a picture of the layout grid. Do not ask for it again in this answer.';

export const SEE_LAYOUT_UNAVAILABLE =
  'The app could not take a picture of the layout grid in this browser. Do not guess what it looks like.';
