import { z } from 'zod';
import { CONSTRAINTS } from '@/core/constants';
import { toMm } from '@/shared/utils/lengthUnit';
import type { LengthUnit } from '@/shared/utils/lengthUnit';

export const PLAN_LIMITS = {
  BINS_MAX: 60,
  CATEGORIES_MAX: 20,
  LAYERS_MAX: 10,
  ITEMS_MAX: 20,
  HEIGHT_UNITS_MAX: 50,
} as const;

const isHalfStep = (value: number): boolean => Number.isInteger(value * 2);

const gridSize = z
  .number()
  .min(CONSTRAINTS.GRID_MIN)
  .max(CONSTRAINTS.GRID_MAX)
  .refine(isHalfStep, 'Use whole or half grid units.');

const heightUnits = z
  .number()
  .int()
  .min(CONSTRAINTS.MIN_BIN_HEIGHT)
  .max(PLAN_LIMITS.HEIGHT_UNITS_MAX);

const shortName = z.string().trim().min(1).max(CONSTRAINTS.LABEL_MAX_LENGTH);

const planBin = z
  .object({
    label: shortName.describe('A short label for the bin.'),
    items: z
      .array(z.string().trim().min(1).max(CONSTRAINTS.ITEM_NAME_MAX_LENGTH))
      .max(PLAN_LIMITS.ITEMS_MAX)
      .optional()
      .describe('What the bin holds.'),
    width: gridSize.describe('Width in grid units of 42 mm, whole or half.'),
    depth: gridSize.describe('Depth in grid units of 42 mm, whole or half.'),
    turn: z
      .boolean()
      .optional()
      .describe(
        'false keeps the bin as given: its width runs left to right and its depth front to back. Set it when a bin must run one way, such as cutlery front to back. Leave it out to let the plan turn the bin where it packs better.'
      ),
    height: heightUnits.describe('Height in height units of 7 mm.'),
    category: shortName.optional().describe('One of the category names.'),
    use: z
      .enum(['everyday', 'occasional'])
      .optional()
      .describe(
        'How often people use the bin. Inside its category, an occasional bin never goes in front of an everyday bin, though it can stand beside one. A category with more occasional than everyday bins goes behind the others where it can. Leave it out when you do not know.'
      ),
    layer: z
      .number()
      .int()
      .min(1)
      .max(PLAN_LIMITS.LAYERS_MAX)
      .optional()
      .describe('1, the default, for the baseplate; 2 or more to rest on bins below.'),
    count: z
      .number()
      .int()
      .min(1)
      .max(PLAN_LIMITS.BINS_MAX)
      .optional()
      .describe('How many of this bin. Default 1.'),
  })
  .strict();

const askPlanBin = planBin
  .extend({
    stackingLip: z
      .boolean()
      .optional()
      .describe(
        'false gives the bin no stacking lip, for long items such as utensils that lie across the rim. Only on the top layer, and not with design. When the reader saves the plan, the app makes a design with no stacking lip for each size of these bins and links them to it. Leave it out for the default lip.'
      ),
  })
  .strict();

// Only the app door can read designs, so only its plans and the links that
// they write name one; the docs door and MCP take plans without it.
const appPlanBin = askPlanBin
  .extend({
    design: z
      .string()
      .regex(/^[A-Za-z0-9_-]{1,64}$/)
      .optional()
      .describe(
        "The id of the reader's design that this bin is, from list_my_designs, with the width, depth and height that the list names. The plan opens with the bin linked to that design."
      ),
  })
  .strict();

const planFields = {
  title: z
    .string()
    .trim()
    .min(1)
    .max(CONSTRAINTS.NAME_MAX_LENGTH)
    .optional()
    .describe('The layout name.'),
  drawer: z
    .object({
      width: z.number().positive(),
      depth: z.number().positive(),
      height: z.number().positive().optional(),
      unit: z.enum(['mm', 'cm', 'in']),
    })
    .strict()
    .optional()
    .describe('The inside size of the drawer, as measured. Give this or grid.'),
  grid: z
    .object({
      width: gridSize,
      depth: gridSize,
      height: heightUnits
        .optional()
        .describe('The drawer height in height units of 7 mm, if known.'),
    })
    .strict()
    .optional()
    .describe('The grid size in units, when there is no measurement. Give this or drawer.'),
  halfGrid: z
    .boolean()
    .optional()
    .describe(
      'With a measured drawer: true fits the grid in half units, as Half-grid mode does, where that fits tighter. A bin in half units turns it on by itself.'
    ),
  categories: z
    .array(shortName)
    .min(1)
    .max(PLAN_LIMITS.CATEGORIES_MAX)
    .optional()
    .describe(
      'Category names. Bins of one category share a color and sit together in one block where it fits.'
    ),
};

// A plan link holds the bed, so the app reads it. The docs door takes plans without it.
const bedField = {
  bed: z
    .object({
      width: z.number().positive(),
      depth: z.number().positive().optional(),
      unit: z.enum(['mm', 'cm', 'in']),
    })
    .strict()
    .optional()
    .describe(
      `The print bed, from ${CONSTRAINTS.PRINT_BED_MM_MIN} to ${CONSTRAINTS.PRINT_BED_MM_MAX} mm on each side. Without a depth, the bed is square. The plan opens with this bed, and the result names the bins that print in pieces on it. ${CONSTRAINTS.PRINT_BED_MM_DEFAULT} mm square when not given.`
    ),
};

const binsOf = <T extends z.ZodType>(bin: T) =>
  z
    .array(bin)
    .max(PLAN_LIMITS.BINS_MAX)
    .describe('The bins to place. Empty for the drawer alone, with its grid and no bins.');

interface RefinedPlan {
  readonly drawer?: unknown;
  readonly grid?: unknown;
  readonly bed?: { readonly width: number; readonly depth?: number; readonly unit: LengthUnit };
  readonly categories?: readonly string[];
  readonly bins: readonly {
    readonly label: string;
    readonly category?: string;
    readonly layer?: number;
    readonly count?: number;
    readonly design?: string;
    readonly stackingLip?: boolean;
  }[];
}

function refinePlan(plan: RefinedPlan, ctx: z.RefinementCtx): void {
  if ((plan.drawer === undefined) === (plan.grid === undefined)) {
    ctx.addIssue({ code: 'custom', message: 'Give either a measured drawer or a grid size.' });
  }
  if (plan.bed !== undefined) {
    const { width, depth = width, unit } = plan.bed;
    const onBed = (value: number): boolean => {
      const sideMm = toMm(value, unit);
      return sideMm >= CONSTRAINTS.PRINT_BED_MM_MIN && sideMm <= CONSTRAINTS.PRINT_BED_MM_MAX;
    };
    if (!onBed(width) || !onBed(depth)) {
      ctx.addIssue({
        code: 'custom',
        message: `A print bed side must be from ${CONSTRAINTS.PRINT_BED_MM_MIN} to ${CONSTRAINTS.PRINT_BED_MM_MAX} mm.`,
      });
    }
  }
  const total = plan.bins.reduce((sum, bin) => sum + (bin.count ?? 1), 0);
  if (total > PLAN_LIMITS.BINS_MAX) {
    ctx.addIssue({
      code: 'custom',
      message: `A plan holds at most ${PLAN_LIMITS.BINS_MAX} bins after counts; this one has ${total}.`,
    });
  }
  const names = (plan.categories ?? []).map((name) => name.toLowerCase());
  if (new Set(names).size !== names.length) {
    ctx.addIssue({ code: 'custom', message: 'Category names must differ.' });
  }
  for (const bin of plan.bins) {
    if (bin.category !== undefined && !names.includes(bin.category.toLowerCase())) {
      ctx.addIssue({
        code: 'custom',
        message: `Bin "${bin.label}" names category "${bin.category}", which is not in categories.`,
      });
    }
  }
  const layers = new Set(plan.bins.map((bin) => bin.layer ?? 1));
  // Bounded by the limit: a field error does not stop this check, and a crafted
  // layer number must not set the loop length.
  const top = Math.min(Math.max(...layers), PLAN_LIMITS.LAYERS_MAX);
  for (let layer = 1; layer <= top; layer++) {
    if (!layers.has(layer)) {
      ctx.addIssue({
        code: 'custom',
        message: `Layers must be filled from 1 up; no bin is on layer ${layer}.`,
      });
    }
  }
  for (const bin of plan.bins) {
    if (bin.stackingLip !== false) continue;
    const layer = bin.layer ?? 1;
    if (bin.design !== undefined) {
      ctx.addIssue({
        code: 'custom',
        message: `Bin "${bin.label}" names a design, which sets its own stacking lip. Leave out stackingLip.`,
      });
    } else if (layer < top) {
      ctx.addIssue({
        code: 'custom',
        message: `Bin "${bin.label}" is on layer ${layer}, below the top layer ${top}, so bins rest on it and it needs its stacking lip.`,
      });
    }
  }
}

/** The parts of a plan that the planner of several drawers shares. */
export const planParts = { bin: planBin, ...planFields, ...bedField, shortName };

/** A plan as the docs door takes it: its bins name no design. */
export const publicPlanInput = z
  .object({ ...planFields, bins: binsOf(askPlanBin) })
  .strict()
  .superRefine(refinePlan);

/** A plan as MCP takes it: its bins name no design and no lip, and it can name a print bed. */
export const mcpPlanInput = z
  .object({ ...planFields, ...bedField, bins: binsOf(planBin) })
  .strict()
  .superRefine(refinePlan);

/** A plan as the app door and a plan link take it. */
export const planInput = z
  .object({ ...planFields, ...bedField, bins: binsOf(appPlanBin) })
  .strict()
  .superRefine(refinePlan);

export type PlanInput = z.infer<typeof planInput>;
export type PlanBin = PlanInput['bins'][number];
