import { z } from 'zod';
import { CONSTRAINTS } from '@/core/constants';
import {
  DESIGN_EXPORT_FORMATS,
  DESIGN_HASH_PREFIX,
  DESIGN_LINK_MAX_CHARS,
} from '@/shared/plan/designLink';
import { settingChange } from './baseplateChanges';
import { checkFinding } from './checks';
import { CUTOUT_CHANGE_LIMITS, cutoutChange, roomChange } from './cutoutChanges';
import { newToolSet } from './cutoutChanges';
import { myCutoutsData } from './cutoutReader';
import { MAX_SETTING_CHANGES } from './designChanges';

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

export const designBinInput = z
  .object({
    name: z.string().trim().min(1).max(64).describe('The name of the design.'),
    set: z
      .array(designSetting)
      .max(MAX_SETTING_CHANGES)
      .default([])
      .describe('The settings to change, in order. A later change sees the earlier ones.'),
    toolSet: toolSetInput
      .optional()
      .describe(
        'A set of hand tools to cut into the floor, as Add a tool set in the cutout editor: a shaped pocket for each size, with the size engraved beside it and a finger channel across the handles. family is combinationWrench or hexKey, units is metric or sae, and sizes are keys of that catalog, such as "10" or "1/2". The bin becomes solid and grows to hold the set. One set for each call: give the result link as base to add a second set.'
      ),
    pockets: z
      .array(cutoutChange)
      .max(CUTOUT_CHANGE_LIMITS.CHANGES)
      .optional()
      .describe(
        'Changes to the pockets on the floor of a solid bin, in order, as the cutout editor makes them. They run after set and toolSet, and a later change sees the earlier ones. "new.<n>" with a pocket object adds a pocket: shape (rectangle, circle, slot, polygon or trapezoid), x and y (its lower-left corner in mm, from the left and the front inner walls), width and depth in mm, and optional rotation (degrees clockwise about its center), cutDepth in mm, label, sides (a polygon, 3 to 12) and taper (a trapezoid: its top end is width × (1 − taper) wide, from -0.95 to 0.95). For the outline of an item, give shape path with x and y and one outline in mm in its own frame: points, a closed ring of [x, y] pairs with y toward the back (3 to 200), with optional holes, a list of such rings for islands that stay solid; or d, the data of one SVG path with y down, where a sub-path inside the outline is an island. The lower-left corner of the box of the outline goes to x and y. "<id>.<field>" sets one field of the pocket with that id: x, y, width, depth, rotation, cutDepth, label, taper or sides (a polygon keeps its depth and its middle, and its width follows). A pocket also takes the options of the editor, as a field or in the object of a new pocket: clearance (mm of fit, up to 5: across for a circle, polygon, slot or trapezoid, on each side for a path), chamferWidth (mm of bevel at the top edge, up to 5 and under the cut depth) with entryProfile chamfer or round, cornerRadius (mm, for a rectangle or a trapezoid, up to half the shorter side), keepApart (true or false for this pocket, null for the spacing of the bin), depthMode (fixed for cutDepth from the top, floor to hold floorMm of plastic under the pocket, or through to cut through the bottom) with floorMm in mm, leanDeg (whole degrees of tilt, from -80 to 80, with the depth along the tilt), and repeat, which copies the pocket toward +x and +y from where it stands: mode grid or staggered with cols, rows (each up to 50) and pitchX, pitchY (mm from center to center, 1 to 200), or mode radial with count and radius in mm for a ring whose first copy is the pocket, at startAngle on the ring (degrees, 0 by default, so the center is one radius toward -x), and optional rotateToCenter; null removes the repeat. Each copy stays on the floor, a design has 400 pocket copies at most, and a pocket of shape path takes no repeat. A repeat takes labels, one name for each copy: top row first and left to right for rows and columns, and in the order of the ring for a ring. A copy past the end of the list has the label of the pocket, a later repeat without labels keeps the list, and labels null removes it. "<id>" with null removes the pocket. The arrange tools take pocket ids: "arrange.<n>" packs the pockets that ids names, or every pocket (optional gap in mm, staggered, turn); "align.<n>" aligns two or more (mode left, centerX, right, top, middleY or bottom); "distribute.<n>" spaces three or more (axis horizontal or vertical); "center.<n>" centers them in the bin (axis both, x or y); "fit.<n>" packs every pocket into the corner of the floor, as for the smallest bin that holds them. "applyFix.<n>" with a pocket id applies the cutout editor\'s own fix for a finding of the checks: kind floor leaves the thinnest floor that prints well, and kind island removes islands too thin to print. Give the kind when a pocket has both. "smooth.<n>" cleans the outline of a pocket of shape path: id, simplify (how far in mm the outline may stray to lose detail, up to 2 in steps of 0.05), and optional curves, straighten and roundInside (mm, up to 5 in steps of 0.5). The cleaned pocket never reaches inside the original, so it never gets tighter. At most 8 cleanups go in one call, and cleanups and arrange tools go in separate calls. "fingerAccess.<n>" with a pocket id places a finger cut beside that pocket, as the editor\'s Add finger access does: a slot 20 mm wide with a curved floor, across the middle of a long side, so a fingertip gets beside the tool and lifts it. The cut stays with the pocket when an arrange tool moves it. On a slot or a circle, finger (curved or flat, null for none) makes the pocket itself a finger cut. scoop rounds the floor into the walls so a part slides out under a fingertip: a radius in mm, up to the depth of the pocket and half of its short side, or for a rectangle w and d (one radius for each axis) with optional edges (left, right, front, back as true or false). cradle (true or false) gives a rectangle an arc for a floor across its width, the same along its length, so a can or a bottle lies in it on its side; cutDepth is then the depth at the middle. openSides opens walls of the bin so a part slides in from the side: a list of side (front, back, left, right, in the frame of the bin), optional widthMm for a channel narrower than the pocket, and optional tunnel (true keeps the wall above the pocket); null closes them. A leaning pocket and a text pocket open no wall, and a cradle opens only the walls at its two ends. split cuts the two sides of a line to two depths, for a tool with a thick end: a and b are points [x, y] in mm from the middle of the pocket, before its rotation, and the line through them must cross the outline two times. The side to the left of the direction from a to b keeps the depth of the pocket, and the side to the right takes cutDepth, or floorMm (the plastic left under it); null removes the split. The bin becomes solid when the call names no style. The result lists the pockets with their ids.'
      ),
    listPockets: z
      .boolean()
      .optional()
      .describe(
        'True lists the pockets on the floor with their ids in the result, for a call that changes none. A tool set has many.'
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
        'The link from an earlier design_bin result. The changes then apply to that design, not to the defaults. With no set, no toolSet and no pockets, the call checks that design and changes nothing: the design keeps its own name.'
      ),
    bed: z
      .object({
        width: z.number().positive(),
        depth: z.number().positive().optional(),
        unit: z.enum(['mm', 'cm', 'in']),
      })
      .strict()
      .optional()
      .describe(
        `The print bed for the checks, from ${CONSTRAINTS.PRINT_BED_MM_MIN} to ${CONSTRAINTS.PRINT_BED_MM_MAX} mm on each side. Without a depth, the bed is square. ${CONSTRAINTS.PRINT_BED_MM_DEFAULT} mm square when not given. The link does not hold the bed.`
      ),
    exportFormat: z
      .enum(DESIGN_EXPORT_FORMATS)
      .optional()
      .describe(
        'Gives exportLink in the result, and fileLink when the server makes print files, for a person who wants the file to print: stl for each slicer, 3mf for a design with more than one color, step for CAD.'
      ),
  })
  .strict();
export type DesignBinInput = z.infer<typeof designBinInput>;

const mm = z.number().describe('In mm.');
// One arrange tool moves every pocket of the floor, so the changes do not bound the counts.
const count = z.number().int().min(0).max(100_000);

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
  floor: myCutoutsData
    .omit({ design: true })
    .extend({
      added: count.describe('The pockets that this call added.'),
      changed: count.describe('The pockets that this call changed.'),
      removed: count.describe('The pockets that this call removed.'),
      room: z
        .array(roomChange)
        .optional()
        .describe(
          'After a fit: the smaller bin that holds the pockets, as settings for set in a later call.'
        ),
    })
    .optional()
    .describe(
      "The floor of a solid bin and its pockets, as the cutout editor lists them, when the call changes pockets or asks for the list. Each pocket's x and y are its lower-left corner in mm, from the left and the front inner walls, before any turn. Use an id as a path in pockets in a later call."
    ),
  bedMm: z.object({ width: mm, depth: mm }).describe('The print bed of the checks.'),
  findings: z
    .array(checkFinding.extend({ text: z.string().describe('The finding in a sentence.') }))
    .describe(
      "The bin designer's checks of the design: its ranges, features that the other settings rule out, the lid, and the fit on the print bed. A problem stops a good print; a warning is a thing to tell the person. It includes the pockets on a solid floor: pockets that meet, a thin wall or floor beside a pocket, a pocket in the wall or past the floor, and a cut that stops short. Empty when the checks find nothing."
    ),
  link: z.string().describe('Opens the design in the bin designer as a new design.'),
  exportLink: z
    .string()
    .optional()
    .describe(
      'With exportFormat: opens the design as link does, with the export dialog open on that format. The person starts the download there with one click. The app changes a format that the design cannot have, such as stl for a design with colors.'
    ),
  fileLink: z
    .string()
    .optional()
    .describe(
      'With exportFormat, when the server makes print files: downloads the file for 24 hours, as 3MF for a design that shows more than one color. The server makes it on the first open, which can take some minutes for a large bin, with the default print settings and the whole bin in one piece. The export dialog of exportLink can split a bin for the print bed and use the print settings of the person.'
    ),
});
export type DesignBinData = z.infer<typeof designBinData>;

export const savedDesignData = z.object({ designId: z.string().max(64), design: designBinData });
export type SavedDesignData = z.infer<typeof savedDesignData>;
