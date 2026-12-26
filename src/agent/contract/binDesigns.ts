import { z } from 'zod';

export const CREATE_BIN_DESIGNS = 'create_bin_designs';

export const createBinDesignsInput = z.object({}).strict();

const count = z.number().int().min(0).max(10_000);

export const createBinDesignsData = z.discriminatedUnion('outcome', [
  z
    .object({
      outcome: z.literal('applied'),
      /** The designs that the bins link to now, new and used again. */
      designs: count,
      bins: count,
      /** Bins that no plain design can be made for. */
      left: count,
    })
    .strict(),
  z.object({ outcome: z.literal('refused'), reason: z.string().max(400) }).strict(),
]);
export type CreateBinDesignsData = z.infer<typeof createBinDesignsData>;

export const CREATE_BIN_DESIGNS_DECLINED =
  'The reader chose not to create the designs, so nothing changed. Do not propose it again in this answer.';
export const CREATE_BIN_DESIGNS_UNAVAILABLE =
  'The app could not prepare the designs. Nothing changed. An app that was open since before an update does not have this step yet, so tell the reader to reload the page and ask again, or to click Create the missing designs in the export window of the layout.';

export function formatCreateBinDesigns(data: CreateBinDesignsData): string {
  if (data.outcome === 'refused') {
    return `The app refused this: ${JSON.stringify(data.reason)}. Tell the reader what stops it.`;
  }
  const { designs, bins, left } = data;
  const linked = `${bins} ${bins === 1 ? 'bin' : 'bins'} of the open layout link to ${designs} plain ${designs === 1 ? 'design' : 'designs'} now, one for each size.`;
  const rest =
    left === 0
      ? ''
      : ` ${left} ${left === 1 ? 'bin still links' : 'bins still link'} to no design, because no plain design fits them: the reader opens each one and chooses a design.`;
  return `The reader applied it. ${linked}${rest} list_my_designs gives the designs with their ids, and the export of the layout holds these bins now. The Undo on the card removes the links and leaves the designs in the library.`;
}
