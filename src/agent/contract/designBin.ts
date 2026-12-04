import { z } from 'zod';
import { DESIGN_HASH_PREFIX, DESIGN_LINK_MAX_CHARS } from '@/shared/plan/designLink';
import { settingChange } from './baseplateChanges';

const designSetting = settingChange.extend({
  path: settingChange.shape.path.describe(
    'The setting, as the BinParams part of the bin design JSON Schema names it: a key such as width, or a dotted path into an object such as compartments.cols.'
  ),
  value: settingChange.shape.value.describe(
    'The new value, in the units that the schema names. null removes an optional setting, so it goes back to its default.'
  ),
});

export const designBinInput = z
  .object({
    name: z.string().trim().min(1).max(64).describe('The name of the design.'),
    set: z
      .array(designSetting)
      .min(1)
      .max(40)
      .describe('The settings to change, in order. A later change sees the earlier ones.'),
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
      widthMm: mm.describe('The grid footprint in mm. The printed body is 0.5 mm less.'),
      depthMm: mm.describe('The grid footprint in mm. The printed body is 0.5 mm less.'),
      heightMm: mm.describe(
        'How tall the bin stands in mm, with its raised walls, stacking lip and lid, on no baseplate.'
      ),
    })
    .describe('The space that the bin takes in a drawer.'),
  changes: z
    .array(
      z.object({
        path: z.string(),
        from: z.unknown().describe('The value before, or null for a setting that was not set.'),
        to: z.unknown().describe('The value after, or null for a setting that the change removed.'),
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
