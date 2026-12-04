import { z } from 'zod';
import { DESIGN_HASH_PREFIX, DESIGN_LINK_MAX_CHARS } from '@/shared/plan/designLink';
import { settingChange } from './baseplateChanges';

export const designBinInput = z
  .object({
    name: z.string().trim().min(1).max(64).describe('The name of the design.'),
    set: z
      .array(settingChange)
      .min(1)
      .max(40)
      .describe(
        'The settings to change, in order. A later change sees the earlier ones. Each path names a setting of BinParams in the bin design JSON Schema: a key such as width, or a dotted path such as compartments.cols.'
      ),
    base: z
      .string()
      .max(DESIGN_LINK_MAX_CHARS + 200)
      .refine(
        (link) => link.includes(DESIGN_HASH_PREFIX),
        'Give a link from an earlier design_bin result.'
      )
      .optional()
      .describe(
        'The link from an earlier design_bin result. The changes then apply to that design, not to the defaults.'
      ),
  })
  .strict();
export type DesignBinInput = z.infer<typeof designBinInput>;

const mm = z.number().describe('In mm.');

export const designBinData = z.object({
  name: z.string(),
  size: z
    .object({
      width: z.number().describe('In grid units.'),
      depth: z.number().describe('In grid units.'),
      height: z.number().describe('In height units.'),
      widthMm: mm,
      depthMm: mm,
      heightMm: mm.describe('The body height in mm, with no stacking lip.'),
    })
    .describe('The outside size of the bin.'),
  changes: z
    .array(
      z.object({
        path: z.string(),
        from: z.unknown().describe('The value before. Absent for a setting that was not set.'),
        to: z.unknown().describe('The value after.'),
      })
    )
    .describe('Each setting that moved, with the ones that the designer moved to fit.'),
  settings: z
    .record(z.string(), z.unknown())
    .describe(
      'The full settings of the design, as the bin designer stores them. Use these names as paths in a later call.'
    ),
  link: z.string().describe('Opens the design in the bin designer as a new design.'),
});
export type DesignBinData = z.infer<typeof designBinData>;
