import { z } from 'zod';
import { CONSTRAINTS } from '@/core/constants';
import { planParts } from '@/shared/plan/planInput';

export const PLAN_DRAWERS_LIMITS = { DRAWERS_MAX: 8, BINS_MAX: 240, MOVES_MAX: 6 } as const;

const drawerBin = planParts.bin
  .omit({ layer: true })
  .extend({
    drawer: planParts.shortName
      .optional()
      .describe(
        'The name of the drawer that this bin must go in. Leave it out to let the tool choose.'
      ),
  })
  .strict();

export const planDrawersInput = z
  .object({
    title: z
      .string()
      .trim()
      .min(1)
      .max(40)
      .optional()
      .describe('The name of the cabinet or trolley. Each layout name starts with it.'),
    drawers: z
      .array(
        z
          .object({
            name: planParts.shortName.describe('A short name, such as "Top" or "Drawer 3".'),
            drawer: planParts.drawer,
            grid: planParts.grid,
            halfGrid: planParts.halfGrid,
          })
          .strict()
      )
      .min(1)
      .max(PLAN_DRAWERS_LIMITS.DRAWERS_MAX)
      .describe(
        'The drawers, the top one first. Each has a measured drawer or a grid. Give the height: the tool sends a bin only to a drawer that is high enough.'
      ),
    categories: planParts.categories,
    bed: planParts.bed.describe(
      `The print bed, from ${CONSTRAINTS.PRINT_BED_MM_MIN} to ${CONSTRAINTS.PRINT_BED_MM_MAX} mm on each side. Without a depth, the bed is square. Each plan opens with this bed. ${CONSTRAINTS.PRINT_BED_MM_DEFAULT} mm square when not given.`
    ),
    bins: z
      .array(drawerBin)
      .max(PLAN_DRAWERS_LIMITS.BINS_MAX)
      .describe('The bins for all drawers. Each goes on the bottom layer of one drawer.'),
  })
  .strict()
  .superRefine((plan, ctx) => {
    const names = plan.drawers.map((drawer) => drawer.name.toLowerCase());
    if (new Set(names).size !== names.length) {
      ctx.addIssue({ code: 'custom', message: 'Drawer names must differ.' });
    }
    const total = plan.bins.reduce((sum, bin) => sum + (bin.count ?? 1), 0);
    if (total > PLAN_DRAWERS_LIMITS.BINS_MAX) {
      ctx.addIssue({
        code: 'custom',
        message: `The drawers hold at most ${PLAN_DRAWERS_LIMITS.BINS_MAX} bins after counts; this call has ${total}.`,
      });
    }
    const categories = (plan.categories ?? []).map((name) => name.toLowerCase());
    if (new Set(categories).size !== categories.length) {
      ctx.addIssue({ code: 'custom', message: 'Category names must differ.' });
    }
    for (const bin of plan.bins) {
      if (bin.category !== undefined && !categories.includes(bin.category.toLowerCase())) {
        ctx.addIssue({
          code: 'custom',
          message: `Bin "${bin.label}" names category "${bin.category}", which is not in categories.`,
        });
      }
      if (bin.drawer !== undefined && !names.includes(bin.drawer.toLowerCase())) {
        ctx.addIssue({
          code: 'custom',
          message: `Bin "${bin.label}" names drawer "${bin.drawer}", which is not in drawers.`,
        });
      }
    }
  });
export type PlanDrawersInput = z.infer<typeof planDrawersInput>;

const units = z.number().describe('In grid units of 42 mm.');

export const planDrawersData = z.object({
  drawers: z
    .array(
      z.object({
        name: z.string(),
        title: z.string().max(CONSTRAINTS.NAME_MAX_LENGTH).describe('The layout name.'),
        grid: z.object({ width: units, depth: units }),
        heightUnits: z.number().describe('The drawer height, in height units of 7 mm.'),
        bins: z
          .array(
            z.object({
              label: z.string(),
              x: units.describe('From the left edge, in grid units of 42 mm.'),
              y: units.describe('From the front edge, in grid units of 42 mm.'),
              width: units,
              depth: units,
              color: z.string().describe("The category's color, as a hex value."),
            })
          )
          .describe('The bins that the plan placed in this drawer.'),
        stashed: z
          .array(z.object({ label: z.string(), reason: z.string() }))
          .describe('The bins of this drawer that found no place. They open in its stash.'),
        freeCells: z.number().describe('The free floor area, in square grid units of 42 x 42 mm.'),
        link: z.string().describe('Opens the plan of this drawer in the layout editor.'),
      })
    )
    .describe('The drawers, in the order of the call.'),
  left: z
    .array(z.object({ label: z.string(), reason: z.string() }))
    .describe('The bins that are in no drawer.'),
  splitCategories: z
    .array(z.object({ category: z.string(), drawers: z.array(z.string()) }))
    .describe('Each category that is in more than one drawer.'),
});
export type PlanDrawersData = z.infer<typeof planDrawersData>;
