import { z } from 'zod';
import { MAX_SETTING_CHANGES, settingChange } from './baseplateChanges';
import {
  CUTOUT_CHANGE_LIMITS,
  KNIFE_SLOT_TEXT,
  OWN_CALL_HEADS,
  cutoutChange,
} from './cutoutChanges';
import { DESIGN_BINS_MAX } from './designBins';
import { designApplied, designOpened, formatDesignApplied } from './designScreen';

export { MAX_SETTING_CHANGES };

/**
 * A browser act of the app door: the model proposes new settings for the bin
 * design open in the bin designer, or a new design, the designer previews
 * them, and the reader applies them as one designer edit.
 */
export { PROPOSE_DESIGN_CHANGES } from './toolNames';

/**
 * The text settings that the design tool names. A design with no text stores
 * none of them, so its read shows no path for the model to copy.
 */
export const DESIGN_TEXT_PATHS = [
  'compartments.compartmentTexts',
  'label.rowTexts',
  'surfaceText.walls.front',
  'surfaceText.walls.back',
  'surfaceText.walls.left',
  'surfaceText.walls.right',
  'surfaceText.lidText',
  'surfaceText.floorText',
  'surfaceText.floorTextFromBin',
] as const;

const designSetting = settingChange.extend({
  path: settingChange.shape.path.describe(
    'The setting, as read_my_design names it: a key such as height, or a dotted path into an object such as walls.left.depth.'
  ),
  value: settingChange.shape.value.describe(
    'The new value, in the units that read_my_design names. null removes an optional setting, so it goes back to its default.'
  ),
});

/** The most columns or rows of the designer's compartment grid. */
const COMPARTMENT_LINES_MAX = 12;

const designName = z.string().trim().min(1).max(64);

const sizeList = z
  .array(z.number().positive().max(2000).nullable())
  .min(1)
  .max(COMPARTMENT_LINES_MAX);

const compartmentSizesInput = z
  .object({
    columns: sizeList.describe(
      'The inside width of each column in mm, from the left. null takes an equal share of what is left. [null] is one column.'
    ),
    rows: sizeList.describe(
      'The inside depth of each row in mm, from the front, in the same form. [null] is one row.'
    ),
  })
  .strict();
export type CompartmentSizesInput = z.infer<typeof compartmentSizesInput>;

const gridLine = z.number().int().min(1).max(COMPARTMENT_LINES_MAX);
const compartmentMerge = z
  .object({ firstColumn: gridLine, lastColumn: gridLine, firstRow: gridLine, lastRow: gridLine })
  .strict();
export type CompartmentMerge = z.infer<typeof compartmentMerge>;
/** Groups of two cells that fill the largest grid. */
const COMPARTMENT_MERGES_MAX = COMPARTMENT_LINES_MAX ** 2 / 2;

export const packOption = z.object({ turn: z.boolean().optional() }).strict();
export type PackOption = z.infer<typeof packOption>;

const units = z.number().positive().max(1000);
const footprint = z.object({ width: units, depth: units }).strict();
/** The bin before and after a pack, in grid units. */
const packedSize = z.object({ from: footprint, to: footprint }).strict();
export type PackedSize = z.infer<typeof packedSize>;

const binSize = footprint.extend({ height: units });
const grownSize = z.object({ from: binSize, to: binSize }).strict();
export type GrownSize = z.infer<typeof grownSize>;

const moreDesign = z
  .object({
    name: designName.describe('The name of this design.'),
    set: z
      .array(designSetting)
      .max(MAX_SETTING_CHANGES)
      .describe(
        'The settings of this design, in order, on the same base as the first design: the designer defaults with target new, the open design with target copy. Empty only with target copy.'
      ),
  })
  .strict();

export const proposeDesignChangesInput = z
  .object({
    summary: z
      .string()
      .trim()
      .min(1)
      .max(200)
      .describe(
        'One short sentence that says what the changes do, in the language of the reply. The panel shows it.'
      ),
    target: z
      .enum(['open', 'new', 'copy'])
      .describe(
        'open: change the design open in the bin designer, when the reader asks to change that design. new: make a new design from the designer defaults with these settings. Use new for another object, such as a box for a tool that the open design is not for, also while a design is open: the card then lets the reader put it into the open design instead. copy: make a new design from the open design, with each of its settings and pockets, then apply set and pockets to the copy. The open design does not change.'
      ),
    name: designName
      .optional()
      .describe('The name of a new design or a copy. Needed with target new and copy.'),
    set: z
      .array(designSetting)
      .max(MAX_SETTING_CHANGES)
      .describe(
        'The settings to change, in order. A later change sees the earlier ones. Empty only with compartmentSizes, compartmentMerges, raised or pack, or with target copy for a copy as it is.'
      ),
    compartmentSizes: compartmentSizesInput
      .optional()
      .describe(
        'Compartments of exact inside sizes, such as a divider that leaves 54 mm on one side: columns [54, null] with rows [null]. Each divider runs across the whole bin. It replaces the compartments of the design, and runs after set, so set can resize the bin first. Leave compartments.cols and compartments.rows out of set. With more, it goes to the first design only.'
      ),
    compartmentMerges: z
      .array(compartmentMerge)
      .min(1)
      .max(COMPARTMENT_MERGES_MAX)
      .optional()
      .describe(
        'Groups of neighboring compartments, each of which becomes one compartment. It runs last, on the grid that set or compartmentSizes makes, or else on the grid as it is. A group is a full rectangle: columns count from 1 at the left and rows from 1 at the front, and the last ones belong to it. The two left compartments of the front row are firstColumn 1, lastColumn 2, firstRow 1, lastRow 1. With compartmentSizes, count its columns and rows, else those of compartments.cols and compartments.rows. With more, it goes to the first design only.'
      ),
    pockets: z
      .array(cutoutChange)
      .min(1)
      .max(CUTOUT_CHANGE_LIMITS.CHANGES)
      .optional()
      .describe(
        `Pocket changes on the floor, in the form that propose_cutout_changes takes ("new.<n>", "<id>.<field>", "<id>" with null, "toolSet.<n>"), run on the design after the settings. Use it when the pockets need the settings first, such as a pocket in a bin that set turns into Custom cutouts (style solid), or a tool set that needs the bin bigger: the reader sees one card and applies both with one Undo. The ${OWN_CALL_HEADS.join(', ')} ops go in their own propose_cutout_changes call. With more, the pockets go on the first design only. ${KNIFE_SLOT_TEXT}`
      ),
    raised: z
      .array(cutoutChange)
      .min(1)
      .max(CUTOUT_CHANGE_LIMITS.CHANGES)
      .optional()
      .describe(
        `Raised shapes that stand on the floor of a hollow bin, such as pegs, posts or a short wall inside it, in the form that propose_cutout_changes takes with board raised ("new.<n>", "<id>.<field>", "<id>" with null). They run on the design after set, compartmentSizes and compartmentMerges. Use it when one request needs settings and raised shapes, such as a taller bin with pegs in it, or merged compartments with a short wall in one: the reader sees one card and applies both with one Undo. Not with pockets or pack, which need a solid bin. With more, they go on the first design only.`
      ),
    pack: packOption
      .optional()
      .describe(
        'Packs every pocket and sets the bin to the smallest width and depth that hold them, larger or smaller than now, in this one card: use it when the reader wants the smallest bin, or when the pockets do not fit the floor. The app works out the size, so leave width and depth out of set. It runs last, after set and pockets, on a solid bin without a custom footprint. turn false keeps each pocket at its rotation. With more, it goes to the first design only.'
      ),
    more: z
      .array(moreDesign)
      .min(1)
      .max(DESIGN_BINS_MAX - 1)
      .optional()
      .describe(
        `More designs to make in the same card, only with target new or copy, so one call makes up to ${DESIGN_BINS_MAX} designs, such as a design for each bin size. Each has its own name and set. Apply saves them in order and opens the first.`
      ),
  })
  .strict()
  .superRefine((input, ctx) => {
    if (input.target === 'copy' && input.name === undefined) {
      ctx.addIssue({ code: 'custom', path: ['name'], message: 'A copy needs a name.' });
    }
    const sized = input.set.findIndex(({ path }) => path === 'width' || path === 'depth');
    if (input.pack !== undefined && sized !== -1) {
      ctx.addIssue({
        code: 'custom',
        path: ['set', sized],
        message: 'pack works out the width and the depth, so leave them out of set.',
      });
    }
    const solid = (['pockets', 'pack'] as const).find((key) => input[key] !== undefined);
    if (input.raised !== undefined && solid !== undefined) {
      ctx.addIssue({
        code: 'custom',
        path: ['raised'],
        message: `Raised shapes need a hollow bin and ${solid} needs a solid one, so give one of the two.`,
      });
    }
    const isEmpty =
      input.set.length === 0 &&
      input.compartmentSizes === undefined &&
      input.compartmentMerges === undefined &&
      input.raised === undefined &&
      input.pack === undefined;
    if (input.target !== 'copy' && isEmpty) {
      ctx.addIssue({
        code: 'custom',
        path: ['set'],
        message: 'Give at least one change, or use target copy for a copy as it is.',
      });
    }
    if (input.more === undefined) return;
    if (input.target === 'open') {
      ctx.addIssue({
        code: 'custom',
        path: ['more'],
        message: 'more makes new designs, so it goes only with target new or copy.',
      });
      return;
    }
    input.more.forEach((design, index) => {
      if (input.target === 'new' && design.set.length === 0) {
        ctx.addIssue({
          code: 'custom',
          path: ['more', index, 'set'],
          message: 'Give at least one change for each new design.',
        });
      }
    });
  });
export type ProposeDesignChangesInput = z.infer<typeof proposeDesignChangesInput>;

const count = z.number().int().min(0).max(100_000);
const floorCounts = z.object({ added: count, changed: count, removed: count }).strict();
type FloorCounts = z.infer<typeof floorCounts>;

export const MOVED_SETTING_LIMITS = { SETTINGS: 12, PATH: 120, TEXT: 40 } as const;

export const movedValue = z.union([
  z.number(),
  z.boolean(),
  z.null(),
  z.string().max(MOVED_SETTING_LIMITS.TEXT),
]);
const movedSetting = z
  .object({
    path: z.string().max(MOVED_SETTING_LIMITS.PATH),
    from: movedValue.optional(),
    to: movedValue.optional(),
  })
  .strict();
type MovedSetting = z.infer<typeof movedSetting>;

/** What the browser sends back for design changes that the reader saw. */
export const proposeDesignChangesData = z.discriminatedUnion('outcome', [
  z
    .object({
      outcome: z.literal('applied'),
      /** A new design was made and opened. */
      created: z.boolean(),
      copy: z.literal(true).optional(),
      /** The reader put the proposed new design into the open design, in place of its settings. */
      replaced: z.literal(true).optional(),
      /** The id of that new design, which a layout change can link bins to. */
      designId: z.string().max(64).optional(),
      designIds: z.array(z.string().max(64)).max(DESIGN_BINS_MAX).optional(),
      /** Placed bins of the open layout that the change resized, and those it unlinked. */
      resized: count,
      unlinked: count,
      /** The pockets that the same Apply added, changed and removed, when the call had pockets. */
      pockets: floorCounts.optional(),
      /** The same counts for its raised shapes. */
      raised: floorCounts.optional(),
      packed: packedSize.optional(),
      grown: grownSize.optional(),
      alsoChanged: z.array(movedSetting).max(MOVED_SETTING_LIMITS.SETTINGS).optional(),
      moreChanged: count.optional(),
      ...designApplied,
    })
    .strict(),
  z
    .object({
      outcome: z.literal('refused'),
      /** The setting that the app refused, or null for the changes as a whole. */
      path: z.string().max(120).nullable(),
      reason: z.string().max(400),
      made: z
        .array(z.object({ name: z.string().max(64), designId: z.string().max(64) }).strict())
        .max(DESIGN_BINS_MAX)
        .optional(),
    })
    .strict(),
]);
export type ProposeDesignChangesData = z.infer<typeof proposeDesignChangesData>;

export const DESIGN_CHANGES_DECLINED =
  'The reader chose not to apply these design changes, so the design did not change. Do not propose them again in this answer.';
export const DESIGN_CHANGES_UNAVAILABLE =
  'The app could not prepare these design changes: no bin design is open in the bin designer. Open the design with manage_item and propose the changes after the reader applies that, or propose a new design.';

const formatCounts = (counts: FloorCounts | undefined, what: string): string =>
  counts === undefined
    ? ''
    : ` The same Apply added ${counts.added}, changed ${counts.changed} and removed ${counts.removed} ${what}.`;

function formatPacked(packed: PackedSize | undefined): string {
  if (packed === undefined) return '';
  const size = ({ width, depth }: PackedSize['from']): string => `${width} x ${depth}`;
  const [from, to] = [size(packed.from), size(packed.to)];
  return from === to
    ? ` It packed every pocket, and the bin kept its size of ${to} grid units.`
    : ` It packed every pocket, and the bin went from ${from} to ${to} grid units.`;
}

function formatGrown(grown: GrownSize | undefined, bin: string): string {
  if (grown === undefined) return '';
  const { from, to } = grown;
  const sizes = [
    ...(from.width === to.width && from.depth === to.depth
      ? []
      : [`from ${from.width} x ${from.depth} to ${to.width} x ${to.depth} grid units`]),
    ...(from.height === to.height ? [] : [`from ${from.height} to ${to.height} height units`]),
  ];
  return ` The tool set did not fit, so the app made ${bin} bigger: ${sizes.join(', and ')}.`;
}

function formatMoved(moved: readonly MovedSetting[] = [], more = 0): string {
  if (moved.length === 0) return '';
  const list = moved.map(({ path, from, to }) =>
    from === undefined || to === undefined
      ? JSON.stringify(path)
      : `${JSON.stringify(path)} from ${JSON.stringify(from)} to ${JSON.stringify(to)}`
  );
  const rest = more === 0 ? '' : `, and ${more} more ${more === 1 ? 'setting' : 'settings'}`;
  return ` These settings, which the call did not name, changed with it: ${list.join(', ')}${rest}.`;
}

export function formatProposeDesignChanges(
  data: ProposeDesignChangesData,
  summary: string
): string {
  if (data.outcome === 'refused') {
    const where = data.path === null ? 'the changes' : `the change to ${JSON.stringify(data.path)}`;
    const made = data.made ?? [];
    if (made.length > 0) {
      const list = made
        .map(
          (design) =>
            `${JSON.stringify(design.name)} with the id ${JSON.stringify(design.designId)}`
        )
        .join(', ');
      return `The app stopped at ${where}: ${JSON.stringify(data.reason)}. It saved these designs, which the library now holds: ${list}. Any other design of the call was not made. To make those, call propose_design_changes again with them only, or tell the reader what stops them.`;
    }
    return `The app refused ${where}: ${JSON.stringify(data.reason)}. Nothing changed. Fix the changes and call propose_design_changes again, or tell the reader what stops them.`;
  }
  const packed = data.pockets === undefined ? '' : formatPacked(data.packed);
  const counts = `${formatCounts(data.pockets, 'pockets')}${packed}${formatCounts(data.raised, 'raised shapes')}`;
  const pockets = `${counts}${formatGrown(data.grown, data.replaced === true ? 'the proposed bin' : 'the bin')}`;
  const opens = (it: string): string =>
    designOpened(data.build)
      ? `the bin designer opened ${it}`
      : `the app asked the bin designer to open ${it}`;
  if (data.created && data.designIds !== undefined && data.designIds.length > 1) {
    const ids = data.designIds
      .map((id, index) => `design ${index + 1}: ${JSON.stringify(id)}`)
      .join(', ');
    const what = data.copy === true ? 'copies of the open design' : 'new designs';
    const others =
      data.build === undefined
        ? ''
        : ' The bin designer builds only the design that it shows, so it did not build the others.';
    return `The reader made ${data.designIds.length} ${what} (${JSON.stringify(summary)}), and ${opens('the first')}. Their ids, in the order of the call (the first design, then each design of more): ${ids}. To link placed bins to them, call propose_changes with set.design on each bin.${pockets}${others}${formatDesignApplied(data, 'the first design')}`;
  }
  const findings = formatDesignApplied(data);
  if (data.created) {
    const id = data.designId === undefined ? '' : `, with the id ${JSON.stringify(data.designId)}`;
    if (data.copy === true) {
      return `The reader made a copy of the open design, with the id ${JSON.stringify(data.designId ?? '')} (${JSON.stringify(summary)}), and ${opens('the copy')}. The original design did not change, and its linked bins stay linked to it.${pockets}${findings}`;
    }
    return `The reader made the new design (${JSON.stringify(summary)})${id}, and ${opens('it')}.${pockets}${findings}`;
  }
  const linked =
    data.resized + data.unlinked === 0
      ? ''
      : ` In the open layout, ${data.resized} linked bins resized to match${data.unlinked > 0 ? ` and ${data.unlinked} could not and were unlinked` : ''}.`;
  if (data.replaced === true) {
    return `The reader put the proposed design (${JSON.stringify(summary)}) into the open design instead of making a new design. Its settings and pockets replaced those of the open design, which keeps its name and id, and the result has no new design id. One Undo in the bin designer reverts it.${pockets}${linked}${findings}`;
  }
  return `The reader applied the design changes (${JSON.stringify(summary)}). One Undo in the bin designer reverts them.${formatMoved(data.alsoChanged, data.moreChanged)}${pockets}${linked}${findings}`;
}
