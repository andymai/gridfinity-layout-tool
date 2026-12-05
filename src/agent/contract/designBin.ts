import { z } from 'zod';
import { DESIGN_HASH_PREFIX, DESIGN_LINK_MAX_CHARS } from '@/shared/plan/designLink';
import { settingChange } from './baseplateChanges';
import { newToolSet } from './cutoutChanges';

const designSetting = settingChange.extend({
  path: settingChange.shape.path.describe(
    'The setting, as the BinParams part of the bin design JSON Schema names it: a key such as width, or a dotted path into an object such as compartments.cols.'
  ),
  value: settingChange.shape.value.describe(
    'The new value, in the units that the schema names. null removes an optional setting, so it goes back to its default.'
  ),
});

const toolSetInput = newToolSet.extend({
  sizes: newToolSet.shape.sizes.describe(
    'Size keys of the catalog for that family and unit system. An unknown size gives a refusal that lists the real ones.'
  ),
  clearanceMm: newToolSet.shape.clearanceMm.describe(
    'The room around each tool, in mm. 0.4 when not given.'
  ),
  labelSizeMm: newToolSet.shape.labelSizeMm.describe(
    'The height of the engraved sizes in mm, from 2 to 12, or 0 for none. 5 when not given.'
  ),
  fingerChannel: newToolSet.shape.fingerChannel.describe(
    'A channel across the handles to lift the tools. True when not given.'
  ),
});

/** The most settings that one call changes, as the design change contract allows. */
export const DESIGN_BIN_MAX_SETTINGS = 40;

export const designBinInput = z
  .object({
    name: z.string().trim().min(1).max(64).describe('The name of the design.'),
    set: z
      .array(designSetting)
      .max(DESIGN_BIN_MAX_SETTINGS)
      .default([])
      .describe('The settings to change, in order. A later change sees the earlier ones.'),
    toolSet: toolSetInput
      .optional()
      .describe(
        'A set of hand tools to cut into the floor, as Add a tool set in the cutout editor: a shaped pocket for each size, with the size engraved beside it and a finger channel across the handles. family is combinationWrench or hexKey, units is metric or sae, and sizes are keys of that catalog, such as "10" or "1/2". The bin becomes solid and grows to hold the set. One set for each call: give the result link as base to add a second set.'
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
      'The settings of the design, as the bin designer stores them, with no cutouts (the lid cutouts too) and no mesh files: the link holds those. Use these names as paths in a later call.'
    ),
  toolSet: z
    .object({
      id: z.string().describe('The id of the set in settings.cutoutToolSets.'),
      pockets: z.number().describe('The number of tool pockets.'),
      fingerChannel: z
        .boolean()
        .describe(
          'False when the call asked for no channel, or when no layout leaves the handles a common stretch for one.'
        ),
    })
    .optional()
    .describe('The tool set that this call cut into the floor.'),
  link: z.string().describe('Opens the design in the bin designer as a new design.'),
});
export type DesignBinData = z.infer<typeof designBinData>;
