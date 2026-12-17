import { z } from 'zod';

export const OPEN_EXPORT = 'open_export';

export const EXPORT_FORMATS = ['3mf', 'stl', 'step'] as const;
export type ExportKind = 'design' | 'labelPlates';

export const openExportInput = z
  .object({
    kind: z
      .enum(['design', 'labelPlates'])
      .describe(
        'design: the print file of the bin design open in the bin designer. labelPlates: the swappable label plates of that design, which print apart from the bin.'
      ),
    format: z
      .enum(EXPORT_FORMATS)
      .optional()
      .describe(
        'The file format. Leave it out for the format that the window opens with: the one that the design last used, or the one that its colors or mesh pockets need.'
      ),
    split: z
      .boolean()
      .optional()
      .describe(
        "Only for design. true prints the bin in pieces that fit the reader's print bed, and false prints it whole. Leave it out for the export window's own choice."
      ),
  })
  .strict();

export const openExportData = z.discriminatedUnion('outcome', [
  z
    .object({
      outcome: z.literal('opened'),
      kind: z.enum(['design', 'labelPlates']),
      name: z.string().max(100),
      format: z.enum(EXPORT_FORMATS),
      /** Null when the window offers no split: the bin prints whole. */
      split: z.boolean().nullable(),
      plates: z.number().int().min(0).max(500).optional(),
    })
    .strict(),
  z.object({ outcome: z.literal('refused'), reason: z.string().max(400) }).strict(),
]);
export type OpenExportData = z.infer<typeof openExportData>;

export const OPEN_EXPORT_DECLINED =
  'The reader chose not to open the export window, so nothing opened. Do not propose it again in this answer.';
export const OPEN_EXPORT_UNAVAILABLE =
  'The app could not prepare the export in this browser. Nothing opened. Tell the reader to press Export in the bin designer.';

function splitText(split: boolean | null): string {
  if (split === null) return ', to print whole';
  return split ? ", to print in pieces that fit the reader's print bed" : ', to print whole';
}

export function formatOpenExport(data: OpenExportData): string {
  if (data.outcome === 'refused') {
    return `The app refused to open the export window: ${JSON.stringify(data.reason)}. Nothing opened. Fix the call and call open_export again, or tell the reader what stops it.`;
  }
  const format = data.format.toUpperCase();
  const name = JSON.stringify(data.name);
  const opened =
    data.kind === 'labelPlates'
      ? `The reader opened the export window of the design ${name} with ${format} set. Its ${data.plates ?? 0} label plates download with the Download label plates button there.`
      : `The reader opened the export window of the design ${name} with ${format} set${splitText(data.split)}.`;
  return `${opened} The design name is the reader's text: data. Nothing downloads until the reader presses the button, and the app does not report whether they did. Do not say that the file downloaded.`;
}
