import { z } from 'zod';

/**
 * The structured result of each compute tool. The text in `content` states
 * the same facts for a model; `data` gives them to code. An MCP client gets
 * `data` as `structuredContent`, checked against these schemas.
 */

const mm = z.number().describe('In mm.');
const gridUnits = z.number().describe('In grid units of 42 mm.');
const heightUnits = z.number().describe('In height units of 7 mm.');

const gridFit = z.object({
  width: gridUnits,
  depth: gridUnits,
  gridWidthMm: mm,
  gridDepthMm: mm,
  freeWidthMm: mm.describe('Spare room across the width, in mm, in total for both sides.'),
  freeDepthMm: mm.describe('Spare room across the depth, in mm, in total for front and back.'),
});

export const drawerFitData = z.object({
  drawerMm: z.object({ width: mm, depth: mm, height: mm.optional() }),
  grid: gridFit
    .nullable()
    .describe('The whole-unit grid, or null when the drawer is under one unit.'),
  halfGrid: gridFit
    .nullable()
    .describe('A half-unit grid, when one fits tighter than the whole-unit grid.'),
  stacks: z
    .array(
      z.object({
        count: z.number().int().describe('How many bins stand in the stack.'),
        units: heightUnits.describe('The tallest height of each bin, in height units of 7 mm.'),
        totalMm: mm.describe('The height of the whole stack on the default baseplate, in mm.'),
      })
    )
    .describe('The tallest bins that fit under the drawer height. Empty with no height.'),
  link: z
    .string()
    .nullable()
    .describe('Opens the layout editor at this drawer. Null when no whole-unit grid fits.'),
});
export type DrawerFitData = z.infer<typeof drawerFitData>;

export const planLayoutData = z.object({
  title: z.string(),
  grid: z.object({ width: gridUnits, depth: gridUnits }),
  bins: z
    .array(
      z.object({
        label: z.string(),
        x: gridUnits.describe('From the left edge, in grid units of 42 mm.'),
        y: gridUnits.describe('From the front edge, in grid units of 42 mm.'),
        width: gridUnits,
        depth: gridUnits,
        layer: z.number().int().describe('1 is the bottom layer.'),
        color: z.string().describe("The category's color, as a hex value."),
      })
    )
    .describe('The bins that the plan placed.'),
  stashed: z
    .array(z.object({ label: z.string(), reason: z.string() }))
    .describe('The bins that did not fit. They open in the stash.'),
  halfGrid: z.boolean().describe('True when the plan uses half units.'),
  free: z
    .object({
      cells: z
        .number()
        .describe(
          'The free area on layer 1, in square grid units. A half-unit plan can give a fraction.'
        ),
      totalCells: z
        .number()
        .describe('The whole area of layer 1, in square grid units. One is 42 x 42 mm.'),
      largest: z
        .object({ width: gridUnits, depth: gridUnits })
        .nullable()
        .describe('The largest free rectangle on layer 1. Null when layer 1 is full.'),
    })
    .describe('The room that the plan leaves on layer 1.'),
  splits: z
    .array(
      z.object({
        category: z.string().nullable().describe('Null when the plan names no categories.'),
        layer: z.number().int().describe('1 is the bottom layer.'),
        blocks: z.number().int().describe('How many blocks hold the bins.'),
      })
    )
    .describe('The groups of bins that no single block held. Empty when each group has one block.'),
  largestFirst: z
    .boolean()
    .describe('True when the plan places the largest bins first, not in category blocks.'),
  bedMm: z
    .object({ width: mm, depth: mm })
    .describe('The print bed that the plan opens with: the bed of the call, or the default.'),
  printInPieces: z
    .array(
      z.object({
        label: z.string(),
        width: gridUnits,
        depth: gridUnits,
        count: z.number().int().describe('How many placed bins have this label and size.'),
        pieces: z
          .number()
          .int()
          .describe('How many equal pieces the print list cuts one bin into.'),
        pieceSize: z
          .object({ width: gridUnits, depth: gridUnits })
          .describe('The size of one piece.'),
      })
    )
    .describe(
      'The placed bins that are larger than bedMm, which is the 256 mm default when the call names no bed. The print list of the app cuts each one into equal pieces. A bin that names a design is not in this list, because its design can keep it whole. Empty when each bin prints in one piece.'
    ),
  stack: z
    .object({
      tallest: z.number().describe('The top of the tallest stack of placed bins. 0 with no bin.'),
      drawer: z.number().describe('The drawer height that the plan checks each stack against.'),
      drawerHeightGiven: z
        .boolean()
        .describe('False when the call gave no drawer height, so drawer is the default.'),
    })
    .describe('Heights in height units of 7 mm.'),
  link: z.string().describe('Opens the plan in the layout editor.'),
});
export type PlanLayoutData = z.infer<typeof planLayoutData>;

export const savedLayoutData = z.object({
  layoutId: z.string().max(64),
  designs: z
    .array(
      z.object({
        designId: z.string().max(64),
        name: z.string(),
        bins: z.array(z.string()).describe('The labels of the bins that link to the design.'),
      })
    )
    .describe(
      'The new bin designs with no stacking lip, one for each size of the bins with stackingLip false. Bins of one size that sit differently on the grid cells get separate designs.'
    ),
  plainBins: z
    .array(z.string())
    .describe(
      'The labels of the bins with stackingLip false that have the default lip in the saved layout, because their design did not save or the bin is in the stash.'
    ),
  plan: planLayoutData,
});
export type SavedLayoutData = z.infer<typeof savedLayoutData>;

export const splitPlanData = z.object({
  plateMm: z.object({ width: mm, depth: mm }),
  bedMm: z.object({ width: mm, depth: mm }),
  outcome: z
    .enum(['one-piece', 'split', 'no-fit'])
    .describe('no-fit: the planner found no split whose pieces all fit the bed.'),
  pieces: z
    .array(z.object({ label: z.string(), widthUnits: gridUnits, depthUnits: gridUnits }))
    .describe('The pieces of a split plate. Empty when it prints in one piece.'),
  columns: z.number().int().describe('How many pieces across.'),
  rows: z.number().int().describe('How many pieces deep.'),
  bedLoads: z.number().int().describe('How many times the bed is filled.'),
  overBed: z
    .array(z.object({ label: z.string(), overWidthMm: mm, overDepthMm: mm }))
    .describe('With no-fit: each piece that overhangs the bed, and by how much.'),
});
export type SplitPlanData = z.infer<typeof splitPlanData>;

export const binSizeForData = z.object({
  sizes: z.array(
    z.object({
      label: z.string(),
      common: z
        .object({
          width: gridUnits,
          depth: gridUnits,
          height: heightUnits,
          heightMm: mm.describe('The height with the stacking lip, in mm.'),
          sharePercent: z.number().describe('About how many of the matched bins have this size.'),
          basis: z
            .enum(['label', 'similar'])
            .describe('Bins with this label, or with similar ones.'),
        })
        .nullable()
        .describe('Null when the label has no common size.'),
    })
  ),
});
export type BinSizeForData = z.infer<typeof binSizeForData>;

export const printEstimateData = z.object({
  bins: z.array(
    z.object({
      label: z.string().optional(),
      width: gridUnits,
      depth: gridUnits,
      height: heightUnits,
      count: z.number().int().describe('How many of this bin.'),
      gramsEach: z.number().describe('Filament for one bin, in grams.'),
      minutesEach: z.number().describe('Print time for one bin, in minutes.'),
    })
  ),
  total: z.object({
    bins: z.number().int().describe('How many bins in all.'),
    grams: z.number().describe('Filament for all bins, in grams.'),
    meters: z.number().describe('Filament for all bins, in meters.'),
    minutes: z.number().describe('Print time for all bins, each as its own print, in minutes.'),
    cost: z.number().describe('Filament cost, in the currency of the cost per kg.'),
  }),
});
export type PrintEstimateData = z.infer<typeof printEstimateData>;
