import { z } from 'zod';
import { DESIGN_EXPORT_FORMATS } from '@/shared/plan/designLink';
import {
  LAYOUT_FILE_BIN_FILES_MAX,
  LAYOUT_FILE_LABEL_PLATES_MAX,
} from '@/shared/plan/layoutPrintFiles';
import { MAX_INFLATED_BYTES } from '@/shared/plan/planLink';
import { checkFinding } from './checks';

export const CHECK_LAYOUT_LIMITS = { ERRORS: 30, STASHED: 50 } as const;

export const checkLayoutInput = z.object({
  layout: z
    .record(z.string(), z.unknown())
    .refine((file) => JSON.stringify(file).length <= MAX_INFLATED_BYTES, {
      message: 'The layout file is too large.',
    })
    .describe(
      'A whole layout file, as Export Layout of the app writes it: version "1.0", name, drawer (width and depth in grid units, height in height units), gridUnitMm, heightUnitMm, categories, layers (the first is the bottom) and bins. Each bin has an id, the layerId of its layer or `__staging__` for the stash, x from the left and y from the front in grid units, width, depth, height in height units, and the id of its category. Read the docs page "Layout file format" for every field.'
    ),
  exportFormat: z
    .enum(DESIGN_EXPORT_FORMATS)
    .optional()
    .describe(
      `Gives fileLink in the result when the server makes print files: a ZIP of the files of each bin with a design (linkedDesignId and its entry in linkedDesigns), their label plates and the baseplate. A design makes one bin file, and more when its bins print different captions, overhangs or slants. A layout whose export makes more than ${LAYOUT_FILE_BIN_FILES_MAX} bin files, or more than ${LAYOUT_FILE_LABEL_PLATES_MAX} label plates, gets no link. stl for each slicer, 3mf for one slicer project with the parts on build plates, step for CAD.`
    ),
});
export type CheckLayoutInput = z.infer<typeof checkLayoutInput>;

export const checkLayoutData = z.object({
  title: z.string(),
  grid: z.object({ width: z.number(), depth: z.number() }).describe('In grid units.'),
  layers: z.number().int().describe('How many layers the layout has.'),
  bins: z
    .array(
      z.object({
        label: z.string(),
        x: z.number().describe('From the left edge, in grid units.'),
        y: z.number().describe('From the front edge, in grid units.'),
        width: z.number(),
        depth: z.number(),
        layer: z.number().int().describe('1 is the bottom layer.'),
        color: z.string().describe("The category's color, as a hex value."),
      })
    )
    .describe('The bins on the layers, as the app opens them.'),
  stashed: z.array(z.string()).describe('The labels of the bins in the stash.'),
  findings: z
    .array(checkFinding)
    .describe('What the placement checks of the app found. Empty when they found nothing.'),
  designs: z.number().int().describe('How many bin designs the link carries.'),
  link: z.string().describe('Opens the layout in the layout editor as a preview.'),
  fileLink: z
    .string()
    .optional()
    .describe(
      "With exportFormat, when the server makes print files and a bin has a design: downloads the ZIP of the layout export for 24 hours, with the default print settings. The server makes it on the first open, which can take some minutes for a large layout. A server on the person's own computer gives the path of the finished file here instead."
    ),
});
export type CheckLayoutData = z.infer<typeof checkLayoutData>;
