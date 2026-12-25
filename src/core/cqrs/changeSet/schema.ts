import * as z from 'zod';
import { CONSTRAINTS } from '@/core/constants';
import { SLANT_MAX_DEG, SLANT_SIDES, WALL_TAPER_PROFILES } from '@/core/types';
import { OUTLINE_POINTS_MAX } from '@/shared/utils/outlinePoints';

export const CHANGE_SET_LIMITS = {
  OPS_MAX: 100,
  ITEMS_MAX: 20,
  REF_MAX_LENGTH: 32,
  SUMMARY_MAX_LENGTH: 200,
} as const;

const ref = z.string().trim().min(1).max(CHANGE_SET_LIMITS.REF_MAX_LENGTH);
// The command clamps to these bounds, so a value past them would change on its way in.
const bedMm = z.number().min(CONSTRAINTS.PRINT_BED_MM_MIN).max(CONSTRAINTS.PRINT_BED_MM_MAX);

/** An entity that exists (`id`), or one that an earlier op in the set adds (`ref`). */
const entityRef = z.union([
  z.object({ id: z.string().min(1).max(64) }).strict(),
  z.object({ ref }).strict(),
]);

// The descriptions are for the AI model that writes a change set through the
// Ask AI tool propose_changes. Validation does not read them.
const binRef = entityRef.describe(
  '{ id } of a bin in the layout, or { ref } of an earlier addBin.'
);
const layerRef = entityRef.describe(
  '{ id } of a layer in the layout, or { ref } of an earlier addLayer. The stash is { id: "__staging__" }.'
);
const categoryRef = entityRef.describe(
  '{ id } of a category in the layout, or { ref } of an earlier addCategory.'
);
const newRef = ref.describe(
  'A name for what this op adds, so that a later op can use it as { ref }.'
);

const label = z.string().trim().max(CONSTRAINTS.LABEL_MAX_LENGTH);
const items = z
  .array(z.string().trim().min(1).max(CONSTRAINTS.ITEM_NAME_MAX_LENGTH))
  .max(CHANGE_SET_LIMITS.ITEMS_MAX);

// Each op runs the real command, whose own schema and placement rules judge
// the sizes and positions. The commands take any fraction, which the grid
// never makes, so a set holds whole or half units only.
const halfUnits = z.number().multipleOf(0.5);
const place = halfUnits.min(0).max(CONSTRAINTS.GRID_MAX);
const position = {
  x: place.describe('Grid units from the left edge of the grid to the left side of the bin.'),
  y: place.describe('Grid units from the front edge of the grid to the front of the bin.'),
};
const size = {
  width: halfUnits.describe('Width in grid units, whole or half.'),
  depth: halfUnits.describe('Depth in grid units, whole or half.'),
  height: z.number().describe('Height in height units.'),
};

const design = z
  .string()
  .regex(/^[A-Za-z0-9_-]{1,64}$/)
  .nullable()
  .describe(
    "The id of the reader's saved bin design that this bin is, from list_my_designs. The layout then prints that design for the bin. The bin must have the width, depth and height of the design; the width and depth can be swapped. null removes the link."
  );

const addBinOp = z
  .object({
    op: z.literal('addBin'),
    ref: newRef.optional(),
    layer: layerRef,
    ...position,
    ...size,
    label: label.optional(),
    category: categoryRef.optional(),
    items: items.optional().describe('What the bin holds.'),
  })
  .strict();

const named = (set: object): boolean => Object.keys(set).length > 0;
const NAME_ONE = 'Name at least one field to change.';

const margin = {
  extendToMargin: z
    .boolean()
    .describe(
      "Extend into drawer margin, as the bin inspector's switch: the bin's walls grow over the baseplate padding on each drawer edge that it touches. Needs a bin against an edge with padding. A bin with no design can take it too."
    ),
  marginTaper: z
    .object({
      enabled: z.boolean(),
      profile: z.enum(WALL_TAPER_PROFILES),
      bandHeight: z.number().min(0).describe('mm up the wall that a chamfer or a fillet rises.'),
      flare: z.number().min(0).describe('mm of extra width at the rim, beyond the padding.'),
      angleDeg: z.number().min(0).describe("A draft's lean from vertical, in degrees."),
    })
    .partial()
    .strict()
    .refine(named, NAME_ONE)
    .describe(
      "The inspector's taper of the outer wall on the edges that the bin touches: only the fields to change. A draft takes angleDeg; a chamfer or a fillet takes bandHeight and flare. On an edge with padding it needs extendToMargin; on an edge with none it turns the margin on with it."
    ),
};

const slant = z
  .object({
    angleDeg: z
      .number()
      .int()
      .min(1)
      .max(SLANT_MAX_DEG)
      .describe('The lean from vertical, in whole degrees.'),
    side: z
      .enum(SLANT_SIDES)
      .describe('The side of the drawer that the top leans toward. front is y 0, left is x 0.'),
    endSupport: z
      .boolean()
      .optional()
      .describe(
        'A wedge past the lean side that holds the top of a row. Give it to the bin at the lean end of the row. It stands on the cells past that side, which must be free and in the drawer.'
      ),
  })
  .strict()
  .nullable()
  .describe(
    "The bin inspector's Slant: the walls lean toward one side, and the base stays flat on the grid. Name each field: the set replaces the bin's slant. null removes the bin's own slant, and a bin whose linked design leans then leans as its design. A slanted bin stands on the plate: no bin on another layer can stand over or under it."
  );

const locked = z
  .boolean()
  .describe(
    "The bin inspector's Lock size: a locked bin can move, but it keeps its size. To resize a locked bin that the reader wants resized, give locked: false in the same set as the new size. To lock a bin at a new size, resize it first, then lock it with a later updateBin."
  );

const updateFields = { ...size, label, category: categoryRef, items, locked };
const ONLY_CHANGED = 'Only the fields to change.';

const gridSize = halfUnits.min(CONSTRAINTS.GRID_MIN).max(CONSTRAINTS.GRID_MAX);

const laterOps = [
  z.object({ op: z.literal('moveBin'), bin: binRef, layer: layerRef, ...position }).strict(),
  z.object({ op: z.literal('stashBin'), bin: binRef }).strict(),
  z.object({ op: z.literal('deleteBin'), bin: binRef }).strict(),
  z.object({ op: z.literal('addCategory'), ref: newRef, name: label.min(1) }).strict(),
  z.object({ op: z.literal('addLayer'), ref: newRef }).strict(),
  z
    .object({
      op: z.literal('setGridSize'),
      width: gridSize.describe('Grid width in grid units, whole or half.'),
      depth: gridSize.describe('Grid depth in grid units, whole or half.'),
    })
    .strict()
    .describe(
      'Resize the grid of the drawer, as its Grid size controls do. The bins that no longer fit go to the stash.'
    ),
  z
    .object({
      op: z.literal('setGridShift'),
      x: z.number().optional().describe('Grid shift to the right, in mm.'),
      y: z.number().optional().describe('Grid shift to the back, in mm.'),
    })
    .strict()
    .refine((op) => op.x !== undefined || op.y !== undefined, 'Give x, y or both.')
    .describe(
      'Move the grid inside a shaped drawer, as its Grid shift steppers do. The bins that no longer fit go to the stash.'
    ),
  z
    .object({
      op: z.literal('setHalfUnitEdge'),
      column: z
        .enum(['left', 'right'])
        .optional()
        .describe('The side of the half column, on a grid whose width ends in a half unit.'),
      row: z
        .enum(['front', 'back'])
        .optional()
        .describe('The side of the half row, on a grid whose depth ends in a half unit.'),
    })
    .strict()
    .refine((op) => op.column !== undefined || op.row !== undefined, 'Give column, row or both.')
    .describe(
      'Move the half column or the half row of the grid to the other side, as the Half-unit edge position buttons do. Bins keep their x and y.'
    ),
  z
    .object({
      op: z.literal('setLowProfileBase'),
      enabled: z.boolean().describe('true for a low-profile base, false for the standard base.'),
    })
    .strict()
    .describe('Turn the Low-profile base setting of the layout on or off.'),
  z
    .object({
      op: z.literal('setPrintBed'),
      width: bedMm.describe('The bed width in mm.'),
      depth: bedMm.optional().describe('The bed depth in mm. Leave it out for a square bed.'),
    })
    .strict()
    .describe(
      "Set the layout's print bed, as its Print bed field does. The baseplate splits to fit it, and the checks flag a bin that is larger than it."
    ),
] as const;

// The outline schema of the command stops there too.
const outlineMm = z.number().min(0).max(2600);

const setDrawerOutlineOp = z
  .object({
    op: z.literal('setDrawerOutline'),
    points: z
      .array(
        z
          .object({
            x: outlineMm.describe('mm from the left side of the drawer.'),
            y: outlineMm.describe('mm from the front of the drawer.'),
            radius: z
              .number()
              .min(0.1)
              .max(2600)
              .optional()
              .describe(
                'Rounds this corner, in mm. The edges on both sides of it must be straight.'
              ),
            through: z
              .object({ x: outlineMm, y: outlineMm })
              .strict()
              .optional()
              .describe(
                'Bows the edge from this corner to the next one into an arc through this point, at most half a circle.'
              ),
          })
          .strict()
      )
      .min(3)
      .max(OUTLINE_POINTS_MAX)
      .nullable()
      .describe('Each corner of the drawer, in order around it. null makes it a rectangle again.'),
  })
  .strict()
  .describe(
    'Set the inside shape of the drawer, as its Draw shape editor does, for a drawer with a notch, an indent, a post at a wall, a cut corner or a curved wall. Everything is in real mm, not grid units, and it replaces the shape that the drawer has: read_my_layout gives that shape. One closed line goes around the usable floor, so a post in the middle of the drawer cannot be drawn. Give the real sizes of the drawer: a shape past the grid records the size of the drawer, and the grid keeps its size. So put setGridSize first, with the largest grid that the drawer holds. A grid cannot get smaller than the shape that the drawer has, so then take that shape off before setGridSize, with points null. The bins that no longer fit go to the stash, so put this op before the ops that place bins. Ask the reader for each size that you do not have; do not guess one.'
  );

export const changeOpSchema = z.discriminatedUnion('op', [
  addBinOp,
  z
    .object({
      op: z.literal('updateBin'),
      bin: binRef,
      set: z
        .object({ ...updateFields, design, ...margin, slant })
        .partial()
        .strict()
        .refine(named, NAME_ONE)
        .describe(ONLY_CHANGED),
    })
    .strict(),
  setDrawerOutlineOp,
  ...laterOps,
]);

/** The ops for a caller with no list of the reader's designs, which names no design. */
export const plainChangeOpSchema = z.discriminatedUnion('op', [
  addBinOp,
  z
    .object({
      op: z.literal('updateBin'),
      bin: binRef,
      set: z.object(updateFields).partial().strict().refine(named, NAME_ONE).describe(ONLY_CHANGED),
    })
    .strict(),
  ...laterOps,
]);

const setFields = {
  v: z.literal(1),
  layoutId: z.string().min(1).max(64),
  baseRev: z.string().min(1).max(32),
  summary: z.string().trim().min(1).max(CHANGE_SET_LIMITS.SUMMARY_MAX_LENGTH),
};

/**
 * A set of edits to one layout, previewed before it applies. `baseRev` is the
 * `layoutRevision` that the preview saw, so a set made for an older state
 * cannot apply over newer edits.
 */
export const changeSetSchema = z
  .object({
    ...setFields,
    ops: z.array(changeOpSchema).min(1).max(CHANGE_SET_LIMITS.OPS_MAX),
  })
  .strict();

/** A change set that arrives from outside the app, in a link or from an account, which names no design. */
export const plainChangeSetSchema = z
  .object({
    ...setFields,
    ops: z.array(plainChangeOpSchema).min(1).max(CHANGE_SET_LIMITS.OPS_MAX),
  })
  .strict();

export type EntityRef = z.infer<typeof entityRef>;
export type ChangeOp = z.infer<typeof changeOpSchema>;
export type ChangeSet = z.infer<typeof changeSetSchema>;
export type PlainChangeSet = z.infer<typeof plainChangeSetSchema>;
