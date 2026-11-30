import { z } from 'zod';
import { isBoundedJson } from './designReader';

/**
 * A browser act of the app door: the model proposes pockets to add, change or
 * remove on the floor of the bin design open in the bin designer, the board
 * shows them as ghost pockets, and the reader applies them as one designer edit.
 */
export const PROPOSE_CUTOUT_CHANGES = 'propose_cutout_changes';

export const CUTOUT_CHANGE_LIMITS = {
  CHANGES: 40,
  /** The farthest a pocket may sit from the floor's lower-left corner, in mm. */
  POSITION_MM: 1000,
  /** The largest pocket size, in mm. */
  SIZE_MM: 1000,
  /** The deepest pocket, in mm; the fill depth limits it further. */
  DEPTH_MM: 500,
  LABEL: 64,
  POLYGON_SIDES: { min: 3, max: 12 },
} as const;

/** The pocket shapes that a change can add and size; the others only move, turn, relabel or go. */
export const SIZED_POCKET_SHAPES = ['rectangle', 'circle', 'slot', 'polygon'] as const;

const mm = (max: number, min = 0) => z.number().min(min).max(max);

/** The fields of a pocket that a change can set. */
export const POCKET_FIELDS = ['x', 'y', 'width', 'depth', 'rotation', 'cutDepth', 'label'] as const;

// A pocket id from read_my_cutouts (letters, digits, - and _), or new.<n>, then at most one field.
export const CUTOUT_CHANGE_PATH = /^(new\.[1-9][0-9]?|[A-Za-z0-9_-]{1,64})(\.[A-Za-z]+)?$/;

export const cutoutChange = z
  .object({
    path: z.string().max(120).regex(CUTOUT_CHANGE_PATH),
    value: z
      .unknown()
      .refine(
        (value) => value !== undefined && isBoundedJson(value, 0),
        'A plain JSON value: finite numbers, short texts, short lists, no __proto__, constructor or prototype key.'
      ),
  })
  .strict();
export type CutoutChange = z.infer<typeof cutoutChange>;

/** A new pocket, as `new.<n>` takes it. */
export const newPocket = z
  .object({
    shape: z.enum(SIZED_POCKET_SHAPES),
    x: mm(CUTOUT_CHANGE_LIMITS.POSITION_MM, -CUTOUT_CHANGE_LIMITS.POSITION_MM),
    y: mm(CUTOUT_CHANGE_LIMITS.POSITION_MM, -CUTOUT_CHANGE_LIMITS.POSITION_MM),
    width: mm(CUTOUT_CHANGE_LIMITS.SIZE_MM).positive(),
    depth: mm(CUTOUT_CHANGE_LIMITS.SIZE_MM).positive(),
    rotation: mm(360, -360).optional(),
    cutDepth: mm(CUTOUT_CHANGE_LIMITS.DEPTH_MM).positive().optional(),
    label: z.string().max(CUTOUT_CHANGE_LIMITS.LABEL).optional(),
    sides: z
      .number()
      .int()
      .min(CUTOUT_CHANGE_LIMITS.POLYGON_SIDES.min)
      .max(CUTOUT_CHANGE_LIMITS.POLYGON_SIDES.max)
      .optional(),
  })
  .strict();
export type NewPocket = z.infer<typeof newPocket>;

export const proposeCutoutChangesInput = z
  .object({
    summary: z
      .string()
      .trim()
      .min(1)
      .max(200)
      .describe(
        'One short sentence that says what the changes do, in the language of the reply. The panel shows it.'
      ),
    set: z
      .array(cutoutChange)
      .min(1)
      .max(CUTOUT_CHANGE_LIMITS.CHANGES)
      .describe(
        'The changes, in order; a later change sees the earlier ones. "<id>.<field>" sets one field of the pocket with that id from read_my_cutouts: x, y, width, depth, rotation, cutDepth or label. "<id>" with null removes the pocket. "new.<n>" with a pocket object adds one: shape (rectangle, circle, slot or polygon), x, y, width, depth in mm, and optional rotation, cutDepth, label and sides.'
      ),
  })
  .strict();
export type ProposeCutoutChangesInput = z.infer<typeof proposeCutoutChangesInput>;

const count = z.number().int().min(0).max(CUTOUT_CHANGE_LIMITS.CHANGES);

/** What the browser sends back for pocket changes that the reader saw. */
export const proposeCutoutChangesData = z.discriminatedUnion('outcome', [
  z
    .object({
      outcome: z.literal('applied'),
      added: count,
      changed: count,
      removed: count,
    })
    .strict(),
  z
    .object({
      outcome: z.literal('refused'),
      /** The change that the app refused, or null for the changes as a whole. */
      path: z.string().max(120).nullable(),
      reason: z.string().max(400),
    })
    .strict(),
]);
export type ProposeCutoutChangesData = z.infer<typeof proposeCutoutChangesData>;

export const CUTOUT_CHANGES_DECLINED =
  'The reader chose not to apply these pocket changes, so the design did not change. Do not propose them again in this answer.';
export const CUTOUT_CHANGES_UNAVAILABLE =
  'The app could not prepare these pocket changes: no solid bin design is open in the bin designer. Ask the reader to open the design in Bins.';

export function formatProposeCutoutChanges(
  data: ProposeCutoutChangesData,
  summary: string
): string {
  if (data.outcome === 'refused') {
    const where = data.path === null ? 'the changes' : `the change to ${JSON.stringify(data.path)}`;
    return `The app refused ${where}: ${JSON.stringify(data.reason)}. Nothing changed. Fix the changes and call propose_cutout_changes again, or tell the reader what stops them.`;
  }
  return `The reader applied the pocket changes (${JSON.stringify(summary)}): ${data.added} added, ${data.changed} changed and ${data.removed} removed. Call read_my_cutouts to see the pockets as they are now.`;
}
