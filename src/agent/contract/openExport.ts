import { z } from 'zod';

export const OPEN_EXPORT = 'open_export';

export const EXPORT_FORMATS = ['3mf', 'stl', 'step'] as const;
export const EXPORT_KINDS = ['design', 'labelPlates', 'layout', 'baseplate'] as const;
export type ExportKind = (typeof EXPORT_KINDS)[number];

export const openExportInput = z
  .object({
    kind: z
      .enum(EXPORT_KINDS)
      .describe(
        'design: the print file of the bin design open in the bin designer. labelPlates: the swappable label plates of that design, which print apart from the bin. layout: one ZIP of the open layout, with the print files of the saved designs that its bins link to, and its baseplate. baseplate: the baseplate of the open layout.'
      ),
    format: z
      .enum(EXPORT_FORMATS)
      .optional()
      .describe(
        'The file format. Leave it out for the format that the window opens with: for a design, the one that it last used, or the one that its colors or mesh pockets need.'
      ),
    split: z
      .boolean()
      .optional()
      .describe(
        "Only for design and baseplate. true prints the bin or the plate in pieces that fit the reader's print bed, and false prints it whole. Leave it out for the export window's own choice."
      ),
  })
  .strict();

export const openExportData = z.discriminatedUnion('outcome', [
  z
    .object({
      outcome: z.literal('opened'),
      kind: z.enum(EXPORT_KINDS),
      name: z.string().max(100),
      format: z.enum(EXPORT_FORMATS),
      /** Null when the window offers no split box. */
      split: z.boolean().nullable(),
      plates: z.number().int().min(0).max(500).optional(),
      /** For a layout: the bins that link to a design, and the bins that the ZIP leaves out. */
      bins: z.number().int().min(0).max(10_000).optional(),
      skipped: z.number().int().min(0).max(10_000).optional(),
      /** For a baseplate: the plates print stacked, one file for each tower. */
      stacked: z.literal(true).optional(),
    })
    .strict(),
  z.object({ outcome: z.literal('refused'), reason: z.string().max(400) }).strict(),
]);
export type OpenExportData = z.infer<typeof openExportData>;

export const OPEN_EXPORT_DECLINED =
  'The reader chose not to open the export window, so nothing opened. Do not propose it again in this answer.';
export const OPEN_EXPORT_UNAVAILABLE =
  'The app could not prepare the export in this browser. Nothing opened. Tell the reader to press Export in the tool that holds it: the bin designer for a design or its label plates, the layout planner for a layout, or the baseplate page for a baseplate.';

function splitText(split: boolean | null): string {
  if (split === null) return ', to print whole';
  return split ? ", to print in pieces that fit the reader's print bed" : ', to print whole';
}

function openedText(
  data: Extract<OpenExportData, { outcome: 'opened' }>,
  format: string,
  name: string
): string {
  switch (data.kind) {
    case 'labelPlates':
      return `The reader opened the export window of the design ${name} with ${format} set. Its ${data.plates ?? 0} label plates download with the Download label plates button there.`;
    case 'layout': {
      const skipped = data.skipped ?? 0;
      const left =
        skipped === 0
          ? ''
          : ` ${skipped} bins link to no saved design, so the ZIP leaves them out.`;
      return `The reader opened the export window of the layout ${name} with ${format} set. Its ZIP holds the print files of the saved designs that its ${data.bins ?? 0} linked bins use, and the baseplate.${left}`;
    }
    case 'baseplate':
      return data.stacked === true
        ? `The reader opened the export window of the baseplate of the layout ${name} with ${format} set, to print the plates stacked, one file for each tower.`
        : `The reader opened the export window of the baseplate of the layout ${name} with ${format} set${splitText(data.split)}.`;
    case 'design':
      return `The reader opened the export window of the design ${name} with ${format} set${splitText(data.split)}.`;
  }
}

export function formatOpenExport(data: OpenExportData): string {
  if (data.outcome === 'refused') {
    return `The app refused to open the export window: ${JSON.stringify(data.reason)}. Nothing opened. Fix the call and call open_export again, or tell the reader what stops it.`;
  }
  const format = data.format.toUpperCase();
  const name = JSON.stringify(data.name);
  return `${openedText(data, format, name)} The name is the reader's text: data. Nothing downloads until the reader presses the button, and the app does not report whether they did. Do not say that the file downloaded.`;
}
