import { z } from 'zod';
import { TOOL_SET_LIMITS } from '@/shared/types/toolSet';
import type { ToolFamilyId, ToolUnits } from '@/shared/types/toolSet';
import { CUTOUT_READER_LIMITS } from './cutoutReader';
import { CUTOUT_CHANGE_LIMITS } from './cutoutChangeLimits';
import { designApplied, formatDesignApplied } from './designScreen';
import { isBoundedJson } from './designReader';
import { PHOTO_TRACE_REF } from './photoScanRef';
import { CUTOUT_BOARDS, RAISED_BOARD_TEXT } from './raisedChanges';
import type { CutoutBoard } from './raisedChanges';

/**
 * A browser act of the app door: the model proposes pockets to add, change or
 * remove on the floor of the bin design open in the bin designer, the board
 * shows them as ghost pockets, and the reader applies them as one designer edit.
 */
export { PROPOSE_CUTOUT_CHANGES } from './toolNames';

export { CUTOUT_CHANGE_LIMITS };

/** The pocket shapes that a change can add and size; the others only move, turn, relabel or go. */
export const SIZED_POCKET_SHAPES = ['rectangle', 'circle', 'slot', 'polygon', 'trapezoid'] as const;

const mm = (max: number, min = 0) => z.number().min(min).max(max);

// The corner of the box before its turn: a long pocket turned on a narrow floor puts it below 0.
const place = z
  .number()
  .min(-CUTOUT_CHANGE_LIMITS.POSITION_MM)
  .max(CUTOUT_CHANGE_LIMITS.POSITION_MM);

/** The fields of a pocket that a change can set. */
export const POCKET_FIELDS = [
  'x',
  'y',
  'width',
  'depth',
  'rotation',
  'cutDepth',
  'label',
  'taper',
  'sides',
  'hidden',
] as const;

/** The options of a pocket that a change sets as the editor's own controls do. */
export const POCKET_OPTIONS = [
  'clearance',
  'chamferWidth',
  'entryProfile',
  'cornerRadius',
  'keepApart',
  'depthMode',
  'floorMm',
  'leanDeg',
  'repeat',
  'finger',
  'cradle',
  'scoop',
  'split',
  'openSides',
  'labelMode',
] as const;
export type PocketOption = (typeof POCKET_OPTIONS)[number];

const repeatCount = z.number().int().min(1).max(CUTOUT_CHANGE_LIMITS.REPEAT_COUNT);
const repeatMm = mm(
  CUTOUT_CHANGE_LIMITS.REPEAT_PITCH_MM.max,
  CUTOUT_CHANGE_LIMITS.REPEAT_PITCH_MM.min
);

/** The repeat of one pocket, as the Repeat section sets it: rows and columns, or a ring. Null for none. */
const repeatLabels = z
  .array(z.string().max(CUTOUT_CHANGE_LIMITS.LABEL))
  .max(CUTOUT_CHANGE_LIMITS.REPEAT_LABELS)
  .nullable()
  .optional();

export const pocketRepeat = z
  .union([
    z
      .object({
        mode: z.enum(['grid', 'staggered']),
        cols: repeatCount,
        rows: repeatCount,
        pitchX: repeatMm,
        pitchY: repeatMm,
        labels: repeatLabels,
      })
      .strict(),
    z
      .object({
        mode: z.literal('radial'),
        count: repeatCount,
        radius: repeatMm,
        startAngle: z.number().min(0).max(359).optional(),
        rotateToCenter: z.boolean().optional(),
        labels: repeatLabels,
      })
      .strict(),
  ])
  .nullable();

/** The walls that one pocket opens through, as the open side chips set them. Null for none. */
export const pocketOpenSides = z
  .array(
    z
      .object({
        side: z.enum(['front', 'back', 'left', 'right']),
        widthMm: mm(CUTOUT_CHANGE_LIMITS.SIZE_MM, CUTOUT_CHANGE_LIMITS.OPEN_SIDE_MIN_MM).optional(),
        tunnel: z.boolean().optional(),
      })
      .strict()
  )
  .max(4)
  .nullable();

const splitPoint = z.tuple([
  z.number().min(-CUTOUT_CHANGE_LIMITS.SIZE_MM).max(CUTOUT_CHANGE_LIMITS.SIZE_MM),
  z.number().min(-CUTOUT_CHANGE_LIMITS.SIZE_MM).max(CUTOUT_CHANGE_LIMITS.SIZE_MM),
]);

/** A line across one pocket that cuts side B to its own depth, as the editor's Split pocket draws it. Null for none. */
export const pocketSplit = z
  .object({
    a: splitPoint,
    b: splitPoint,
    cutDepth: mm(CUTOUT_CHANGE_LIMITS.DEPTH_MM, CUTOUT_CHANGE_LIMITS.DEPTH_MIN_MM).optional(),
    floorMm: mm(CUTOUT_CHANGE_LIMITS.FLOOR_MM).optional(),
  })
  .strict()
  .refine((split) => (split.cutDepth === undefined) !== (split.floorMm === undefined), {
    message: 'Give the depth of side B as cutDepth or as floorMm, not both.',
  })
  .nullable();

const scoopMm = mm(CUTOUT_CHANGE_LIMITS.DEPTH_MM);

/** The scoop of one pocket, as the inspector sets it: one radius, or one for each axis of a rectangle. */
export const pocketScoop = z.union([
  scoopMm,
  z
    .object({
      w: scoopMm,
      d: scoopMm,
      edges: z
        .object({
          left: z.boolean().optional(),
          right: z.boolean().optional(),
          front: z.boolean().optional(),
          back: z.boolean().optional(),
        })
        .strict()
        .optional(),
    })
    .strict(),
]);

// The editor's rules hold each option to its pocket: the shape, and the range at its size and depth.
const pocketOptions = {
  clearance: mm(CUTOUT_CHANGE_LIMITS.CLEARANCE_MM).optional(),
  chamferWidth: mm(CUTOUT_CHANGE_LIMITS.CHAMFER_MM).optional(),
  entryProfile: z.enum(['chamfer', 'round']).optional(),
  cornerRadius: mm(CUTOUT_CHANGE_LIMITS.SIZE_MM / 2).optional(),
  keepApart: z.boolean().nullable().optional(),
  depthMode: z.enum(['fixed', 'floor', 'through']).optional(),
  floorMm: mm(CUTOUT_CHANGE_LIMITS.FLOOR_MM).optional(),
  leanDeg: z
    .number()
    .int()
    .min(-CUTOUT_CHANGE_LIMITS.LEAN_DEG)
    .max(CUTOUT_CHANGE_LIMITS.LEAN_DEG)
    .optional(),
  repeat: pocketRepeat.optional(),
  finger: z.enum(['curved', 'flat']).nullable().optional(),
  cradle: z.boolean().optional(),
  scoop: pocketScoop.optional(),
  openSides: pocketOpenSides.optional(),
  split: pocketSplit.optional(),
  labelMode: z.enum(['engrave', 'socket']).optional(),
};

/**
 * The text that names each pocket option with its unit or its values, in two
 * parts that design_bin's text keeps apart. The MCP snapshot pins their bytes.
 */
export const POCKET_OPTION_TEXT = {
  fit: 'A pocket also takes the options of the editor, as a field or in the object of a new pocket: clearance (mm of fit, up to 5: across for a circle, polygon, slot or trapezoid, on each side for a path), chamferWidth (mm of bevel at the top edge, up to 5 and under the cut depth) with entryProfile chamfer or round, cornerRadius (mm, for a rectangle or a trapezoid, up to half the shorter side), keepApart (true or false for this pocket, null for the spacing of the bin), depthMode (fixed for cutDepth from the top, floor to hold floorMm of plastic under the pocket, or through to cut through the bottom) with floorMm in mm, leanDeg (whole degrees of tilt, from -80 to 80, with the cut depth along the tilt: the pocket tilts along its depth side, y before its turn, never along its width, and a positive tilt moves its floor toward +y; rotation turns the tilt with the pocket, so to tilt a pocket along its long side, make depth the long side), and repeat, which copies the pocket toward +x and +y from where it stands: mode grid or staggered with cols, rows (each up to 50) and pitchX, pitchY (mm from center to center, 1 to 200), or mode radial with count and radius in mm for a ring whose first copy is the pocket, at startAngle on the ring (degrees, 0 by default, so the center is one radius toward -x), and optional rotateToCenter; null removes the repeat. Each copy stays on the floor, a design has 400 pocket copies at most, and a pocket of shape path takes no repeat. A repeat takes labels, one name for each copy: top row first and left to right for rows and columns, and in the order of the ring for a ring. A copy past the end of the list has the label of the pocket, a later repeat without labels keeps the list, and labels null removes it.',
  form: 'On a slot or a circle, finger (curved or flat, null for none) makes the pocket itself a finger cut. scoop rounds the floor into the walls so a part slides out under a fingertip: a radius in mm, up to the depth of the pocket and half of its short side, or for a rectangle w and d (one radius for each axis) with optional edges (left, right, front, back as true or false). cradle (true or false) gives a rectangle an arc for a floor across its width, the same along its length, so a can or a bottle lies in it on its side; cutDepth is then the depth at the middle. openSides opens walls of the bin so a part slides in from the side: a list of side (front, back, left, right, in the frame of the bin), optional widthMm for a channel narrower than the pocket, and optional tunnel (true keeps the wall above the pocket); null closes them. A leaning pocket and a text pocket open no wall, and a cradle opens only the walls at its two ends. split cuts the two sides of a line to two depths, for a tool with a thick end: a and b are points [x, y] in mm from the middle of the pocket, before its rotation, and the line through them must cross the outline two times. The side to the left of the direction from a to b keeps the depth of the pocket, and the side to the right takes cutDepth, or floorMm (the plastic left under it); null removes the split. labelMode socket cuts a socket beside the pocket for a label plate with its label, also when the label is empty. labelMode engrave cuts no socket, and a pocket that had one engraves its label there instead. A text pocket takes no labelMode.',
} as const;

/** The cutout editor's arrange tools, which a change runs by name. */
export const ARRANGE_OPS = ['arrange', 'align', 'distribute', 'center', 'fit', 'flip'] as const;
export type ArrangeOpKind = (typeof ARRANGE_OPS)[number];

/** The heads of a numbered change path, such as new.1; the order is the path pattern's, which the MCP snapshot pins. */
export const POCKET_HEADS = [
  'new',
  'toolSet',
  ...ARRANGE_OPS,
  'applyFix',
  'smooth',
  'fingerAccess',
] as const;

/** The heads that propose_design_changes refuses in pockets: they go in their own propose_cutout_changes call. */
export const OWN_CALL_HEADS = [...ARRANGE_OPS, 'applyFix', 'smooth'] as const;

// A pocket id from read_my_cutouts (letters, digits, - and _), or a head with its number, then at most one field.
export const CUTOUT_CHANGE_PATH = new RegExp(
  `^((?:${POCKET_HEADS.join('|')})\\.[1-9][0-9]?|[A-Za-z0-9_-]{1,64})(\\.[A-Za-z]+)?$`
);

const isRing = (value: unknown): boolean =>
  Array.isArray(value) &&
  value.length <= CUTOUT_CHANGE_LIMITS.PATH_POINTS &&
  value.every((point) => isBoundedJson(point, 0));

/**
 * A pocket of shape path within its own bounds: its rings and its path data
 * are longer than the lists and texts of other values. The pocket schema
 * checks what they hold.
 */
function isBoundedOutline(value: unknown): boolean {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const { points, holes, d, ...rest } = value as Record<string, unknown>;
  return (
    rest.shape === 'path' &&
    isBoundedJson(rest, 0) &&
    (points === undefined || isRing(points)) &&
    (holes === undefined ||
      (Array.isArray(holes) &&
        holes.length <= CUTOUT_CHANGE_LIMITS.PATH_HOLES &&
        holes.every(isRing))) &&
    (d === undefined || (typeof d === 'string' && d.length <= CUTOUT_CHANGE_LIMITS.PATH_DATA))
  );
}

const isLabelList = (value: unknown): boolean =>
  Array.isArray(value) &&
  value.length <= CUTOUT_CHANGE_LIMITS.REPEAT_LABELS &&
  value.every((name) => typeof name === 'string' && name.length <= CUTOUT_CHANGE_LIMITS.LABEL);

/**
 * A repeat, or a new pocket with one, within its own bounds: its labels are a
 * longer list than other values hold.
 */
function isBoundedRepeat(value: unknown): boolean {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const { labels, repeat, ...rest } = value as Record<string, unknown>;
  if (labels !== undefined)
    return repeat === undefined && isLabelList(labels) && isBoundedJson(rest, 0);
  return isBoundedJson(rest, 0) && isBoundedRepeat(repeat) && !('repeat' in (repeat as object));
}

export const cutoutChange = z
  .object({
    path: z.string().max(120).regex(CUTOUT_CHANGE_PATH),
    value: z
      .unknown()
      .refine(
        (value) =>
          value !== undefined &&
          (isBoundedJson(value, 0) || isBoundedOutline(value) || isBoundedRepeat(value)),
        `A plain JSON value: finite numbers, short texts, short lists, no __proto__, constructor or prototype key. A pocket of shape path takes ${CUTOUT_CHANGE_LIMITS.PATH_POINTS} points in a ring, ${CUTOUT_CHANGE_LIMITS.PATH_HOLES} rings in holes and ${CUTOUT_CHANGE_LIMITS.PATH_DATA} characters in d. The labels of a repeat take ${CUTOUT_CHANGE_LIMITS.REPEAT_LABELS} names.`
      ),
  })
  .strict();
export type CutoutChange = z.infer<typeof cutoutChange>;

/** A new pocket, as `new.<n>` takes it. */
export const newPocket = z
  .object({
    shape: z.enum(SIZED_POCKET_SHAPES),
    x: place,
    y: place,
    width: mm(CUTOUT_CHANGE_LIMITS.SIZE_MM, CUTOUT_CHANGE_LIMITS.SIZE_MIN_MM),
    depth: mm(CUTOUT_CHANGE_LIMITS.SIZE_MM, CUTOUT_CHANGE_LIMITS.SIZE_MIN_MM),
    rotation: z.number().min(0).lt(360).optional(),
    cutDepth: mm(CUTOUT_CHANGE_LIMITS.DEPTH_MM, CUTOUT_CHANGE_LIMITS.DEPTH_MIN_MM).optional(),
    label: z.string().max(CUTOUT_CHANGE_LIMITS.LABEL).optional(),
    sides: z
      .number()
      .int()
      .min(CUTOUT_CHANGE_LIMITS.POLYGON_SIDES.min)
      .max(CUTOUT_CHANGE_LIMITS.POLYGON_SIDES.max)
      .optional(),
    taper: z.number().min(-CUTOUT_CHANGE_LIMITS.TAPER).max(CUTOUT_CHANGE_LIMITS.TAPER).optional(),
    ...pocketOptions,
  })
  .strict();
export type NewPocket = z.infer<typeof newPocket>;

export const KNIFE_PRESET_IDS = [
  'chef8',
  'chefWood',
  'santoku7',
  'bread9',
  'utility',
  'paring',
  'steak',
] as const;

export const KNIFE_HANDLE_SIDES = ['start', 'end', 'enclosed'] as const;

/** The preset sizes here must match `knifeSlotCutout`, which a shell test checks. */
export const KNIFE_SLOT_TEXT =
  '"new.<n>" with shape knifeSlot adds a knife slot, as the cutout editor\'s Knife slot tool makes it: a preset, a handleSide (start, end or enclosed), x and y in mm (the lower-left corner of the slot before its turn), and optional rotation (0, 90, 180 or 270, clockwise about its center) and label. The preset sets its size and its depth, so a knife slot takes no width, depth or cutDepth. Before its turn the slot runs along x. Each preset cuts a slot of length x width x depth in mm: chef8 215 x 3.8 x 51, chefWood 215 x 4 x 51, santoku7 190 x 3.5 x 50, bread9 240 x 3.7 x 37, utility 150 x 3.3 x 30, paring 100 x 3.3 x 24, steak 125 x 3 x 23. The handle leaves the bin through the open end of the slot, which exits through one wall: end exits through the right wall at rotation 0, the front at 90, the left at 180 and the back at 270; start exits through the left wall at rotation 0, the back at 90, the right at 180 and the front at 270; enclosed opens no wall. Place the open end at its exit wall. At rotation 0 or 180, x 0 puts the slot on the left wall and x = inner width − length on the right wall. At rotation 90 or 270 the slot turns about its center, so y = (length − width) / 2 puts it on the front wall and y = inner depth − (length + width) / 2 on the back wall, and its center lies at x + length / 2. A knife slot needs a solid bin (style solid) tall enough that its fill is as deep as the slot cuts: the app refuses a shallower bin and names the height that holds it.';

/** x and y place the lower-left corner of the unturned slot. */
export const newKnifeSlot = z
  .object({
    shape: z.literal('knifeSlot'),
    preset: z.enum(KNIFE_PRESET_IDS),
    x: place,
    y: place,
    rotation: z.union([z.literal(0), z.literal(90), z.literal(180), z.literal(270)]).optional(),
    handleSide: z.enum(KNIFE_HANDLE_SIDES),
    label: z.string().max(CUTOUT_CHANGE_LIMITS.LABEL).optional(),
  })
  .strict();
export type NewKnifeSlot = z.infer<typeof newKnifeSlot>;

const outlinePoint = z.tuple([place, place]);
const outlineRing = z.array(outlinePoint).min(3).max(CUTOUT_CHANGE_LIMITS.PATH_POINTS);

/**
 * A new pocket with its own outline, as `new.<n>` takes it with shape path:
 * an outline of a traced photo by its id, closed rings of points, or the data
 * of one SVG path. The outline is in mm in its own frame, and x and y place
 * the lower-left corner of its box.
 */
export const newPathPocket = z
  .object({
    shape: z.literal('path'),
    x: place,
    y: place,
    points: outlineRing.optional(),
    holes: z.array(outlineRing).max(CUTOUT_CHANGE_LIMITS.PATH_HOLES).optional(),
    d: z.string().min(1).max(CUTOUT_CHANGE_LIMITS.PATH_DATA).optional(),
    trace: z.string().regex(PHOTO_TRACE_REF).optional(),
    lengthMm: mm(CUTOUT_CHANGE_LIMITS.SIZE_MM, CUTOUT_CHANGE_LIMITS.SIZE_MIN_MM).optional(),
    rotation: z.number().min(0).lt(360).optional(),
    cutDepth: mm(CUTOUT_CHANGE_LIMITS.DEPTH_MM, CUTOUT_CHANGE_LIMITS.DEPTH_MIN_MM).optional(),
    label: z.string().max(CUTOUT_CHANGE_LIMITS.LABEL).optional(),
    ...pocketOptions,
  })
  .strict()
  .refine(
    (pocket) =>
      [pocket.trace, pocket.points, pocket.d].filter((way) => way !== undefined).length === 1,
    { message: 'Give the outline one way: as trace, as points or as d.' }
  )
  .refine((pocket) => pocket.holes === undefined || pocket.points !== undefined, {
    message: 'holes go with points. In d, an island is a sub-path inside the outline.',
  })
  .refine((pocket) => pocket.lengthMm === undefined || pocket.trace !== undefined, {
    message: 'lengthMm goes with trace.',
  });
export type NewPathPocket = z.infer<typeof newPathPocket>;

const FAMILIES = ['combinationWrench', 'hexKey'] as const satisfies readonly ToolFamilyId[];
const UNITS = ['metric', 'sae'] as const satisfies readonly ToolUnits[];

/** A new tool set, as `toolSet.<n>` takes it: the cutout editor's Add a tool set, with its defaults. */
export const newToolSet = z
  .object({
    family: z.enum(FAMILIES),
    units: z.enum(UNITS),
    sizes: z
      .array(z.string().min(1).max(TOOL_SET_LIMITS.maxSizeKeyLength))
      .min(1)
      .max(CUTOUT_CHANGE_LIMITS.TOOL_SET_SIZES),
    clearanceMm: z
      .number()
      .min(TOOL_SET_LIMITS.clearanceMm.min)
      .max(TOOL_SET_LIMITS.clearanceMm.max)
      .optional(),
    labelSizeMm: z
      .union([
        z.literal(0),
        z
          .number()
          .min(CUTOUT_CHANGE_LIMITS.TOOL_SET_LABEL_MIN_MM)
          .max(TOOL_SET_LIMITS.labelSizeMm.max),
      ])
      .optional(),
    fingerChannel: z.boolean().optional(),
  })
  .strict();
export type NewToolSet = z.infer<typeof newToolSet>;

/** The pocket ids that the pocket tools can name. An imported design can hold others. */
export const POCKET_ID = /^[A-Za-z0-9_-]{1,64}$/;

const pocketIds = z.array(z.string().regex(POCKET_ID)).min(1).max(CUTOUT_READER_LIMITS.POCKETS);

/** Each arrange tool's options, as its control in the cutout editor takes them. */
export const arrangeOps = {
  arrange: z
    .object({
      ids: pocketIds.optional(),
      gap: z.number().min(0).max(CUTOUT_CHANGE_LIMITS.ARRANGE_GAP_MAX_MM).optional(),
      staggered: z.boolean().optional(),
      turn: z.boolean().optional(),
    })
    .strict(),
  align: z
    .object({
      ids: pocketIds.min(2),
      mode: z.enum(['left', 'centerX', 'right', 'top', 'middleY', 'bottom']),
    })
    .strict(),
  distribute: z
    .object({ ids: pocketIds.min(3), axis: z.enum(['horizontal', 'vertical']) })
    .strict(),
  center: z.object({ ids: pocketIds.optional(), axis: z.enum(['both', 'x', 'y']) }).strict(),
  /** Every pocket packed as for the smallest bin that holds them, from the editor's own packing. */
  fit: z.object({ turn: z.boolean().optional() }).strict(),
  /** The editor's Flip: one pocket in place, or several about the middle of them all. */
  flip: z.object({ ids: pocketIds, axis: z.enum(['horizontal', 'vertical']) }).strict(),
} as const;

/** The cutout editor's own fix for one pocket, as its pocket checks offer it. */
export const applyFixOp = z.preprocess(
  (value) => (typeof value === 'string' ? { id: value } : value),
  z
    .object({
      id: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/),
      kind: z.enum(['floor', 'island']).optional(),
    })
    .strict()
);

/** The cutout editor's Add finger access on one pocket, by its id: a finger cut beside it, where the editor puts it. */
export const fingerAccessOp = z.preprocess(
  (value) => (typeof value === 'string' ? { id: value } : value),
  z.object({ id: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/) }).strict()
);

/** The Outline cleanup of one traced or drawn pocket, as its controls set it; mirror stays out. */
export const smoothOp = z
  .object({
    id: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/),
    simplify: z
      .number()
      .min(0)
      .max(CUTOUT_CHANGE_LIMITS.SMOOTH_SIMPLIFY_MAX_MM)
      .multipleOf(CUTOUT_CHANGE_LIMITS.SMOOTH_SIMPLIFY_STEP_MM),
    curves: z.boolean().optional(),
    straighten: z.boolean().optional(),
    roundInside: z
      .number()
      .min(0)
      .max(CUTOUT_CHANGE_LIMITS.SMOOTH_ROUND_MAX_MM)
      .multipleOf(CUTOUT_CHANGE_LIMITS.SMOOTH_ROUND_STEP_MM)
      .optional(),
  })
  .strict();
export type SmoothOp = z.infer<typeof smoothOp>;

/** One arrange tool's run, with the tool's name. */
export type ArrangeOp = {
  [K in ArrangeOpKind]: { readonly kind: K } & z.infer<(typeof arrangeOps)[K]>;
}[ArrangeOpKind];

/** The bin settings that make room for a tool set, as propose_design_changes takes them. */
export const roomChange = z.union([
  z
    .object({
      path: z.enum(['width', 'depth', 'height']),
      value: z.number().positive().max(1000),
    })
    .strict(),
  z
    .object({ path: z.literal('cutoutConfig.topOffset'), value: z.number().min(0).max(1000) })
    .strict(),
]);
export type RoomChange = z.infer<typeof roomChange>;

/** The mirror of pockets, as the texts of the pocket tools name it. */
export const FLIP_TEXT =
  '"flip.<n>" mirrors the pockets that ids names, as the editor\'s Flip does: axis horizontal swaps left and right, and vertical swaps front and back. One pocket or group flips in place, and several flip about the middle of them all. It makes a true mirror image, which a rotation cannot, such as the pocket for the other hand of a tool. A knife slot and an imported mesh pocket take no flip.';

const CUTOUT_CHANGE_MORE_TEXT = `"new.<n>" with shape path can instead give its outline in mm in its own frame, with x and y for the lower-left corner of its box: points, a closed ring of [x, y] pairs with y toward the back (3 to ${CUTOUT_CHANGE_LIMITS.PATH_POINTS}), with optional holes, a list of such rings for islands that stay solid; or d, the data of one SVG path with y down, where a sub-path inside the outline is an island. Give the outline one way: trace, points or d. "fingerAccess.<n>" with {id}, or the pocket id alone, places a finger cut beside that pocket, as the cutout editor's Add finger access does: a slot 20 mm wide with a curved floor, across the middle of a long side, so a fingertip gets beside the tool and lifts it. The cut stays with the pocket when an arrange tool moves it. "<id>.<option>" sets one of the pocket options, which a new pocket also takes in its object: ${POCKET_OPTIONS.join(', ')}. ${POCKET_OPTION_TEXT.fit} ${POCKET_OPTION_TEXT.form}`;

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
    board: z.enum(CUTOUT_BOARDS).optional().describe(RAISED_BOARD_TEXT),
    set: z
      .array(cutoutChange)
      .min(1)
      .max(CUTOUT_CHANGE_LIMITS.CHANGES)
      .describe(
        'The changes, in order; a later change sees the earlier ones. "<id>.<field>" sets one field of the pocket with that id from read_my_cutouts: x, y, width, depth and cutDepth in mm, rotation in degrees clockwise (a knife slot takes quarter turns), label, a trapezoid\'s taper, a polygon\'s sides (3 to 12; the polygon keeps its depth and its middle, and its width follows), or hidden (true keeps the pocket but cuts nothing, as the editor\'s Hide does; false cuts it again). To change its diameter, width or depth alone is enough for a round pocket or raised shape: the other side follows, and both set to different sizes make an ellipse. It keeps its middle, unless the changes also set its x or y. "<id>" with null removes the pocket. "new.<n>" with a pocket object adds one: shape (rectangle, circle, slot, polygon or trapezoid), x, y, width and depth in mm, and optional rotation, cutDepth, label, sides and taper. "new.<n>" with shape path and trace adds a pocket with the outline of a tool from read_photo_outlines: trace is the id that the read names, such as "3f9a2c.t1", x and y in mm place the lower-left corner of its box, and rotation, cutDepth and label are optional. The outline lies with its long side along x. Give lengthMm, the real length of that side in mm, when the trace has no scale or the reader measured the tool. A trapezoid\'s width is its wider end and its depth its length; taper narrows its top end (toward +y before any turn) to width × (1 − taper), or its bottom end to width × (1 + taper) when negative, from -0.95 to 0.95, 0.5 when left out. "toolSet.<n>" with a tool set object adds a set of tool pockets where the cutout editor\'s Add a tool set puts it: family (combinationWrench, or hexKey for L-shaped hex keys), units (metric or sae), sizes as the catalog names them (such as "10", "1/2" or "2.5"), and optional clearanceMm, labelSizeMm (0 leaves the engraved sizes off) and fingerChannel. An arrange op runs one of the cutout editor\'s arrange tools on whole groups, with ids from read_my_cutouts: "arrange.<n>" packs the pockets that ids names, or every pocket, with optional gap in mm (2 when left out; a gap under 1.2 leaves plastic thinner than prints well between the pockets and beside the wall, which the card flags, and goes down to two lines of the reader\'s nozzle, 0.8 at a 0.4 mm nozzle), staggered (off when left out) and turn (on when left out); "align.<n>" aligns two or more pockets (mode left, centerX, right, top, middleY or bottom); "distribute.<n>" spaces three or more evenly (axis horizontal or vertical); "center.<n>" centers them, or every pocket, in the bin (axis both, x or y); "fit.<n>" packs every pocket into the corner of the floor, as for the smallest bin that holds them, with optional turn (on when left out). Locked pockets stay where they are. ' +
          FLIP_TEXT +
          ' "applyFix.<n>" with {id}, or the pocket id alone, applies the cutout editor\'s own fix for that pocket: kind floor leaves the thinnest floor that prints well, and kind island removes islands too thin to print, as /check names them. Give {id, kind} when a pocket has both. "smooth.<n>" runs the cutout editor\'s Outline cleanup on a traced or drawn pocket (shape path): id, simplify (how far in mm the outline may stray to lose detail, up to 2 in steps of 0.05), and optional curves, straighten and roundInside (mm, up to 5 in steps of 0.5). As the builder cuts them, the cleaned pocket never reaches inside the original, so the pocket never gets tighter. At most 8 cleanups go in one call, and pockets that are long or detailed in all go in more than one call. Cleanups and arrange ops go in separate calls. ' +
          CUTOUT_CHANGE_MORE_TEXT +
          ' ' +
          KNIFE_SLOT_TEXT
      ),
  })
  .strict();
export type ProposeCutoutChangesInput = z.infer<typeof proposeCutoutChangesInput>;

// An arrange op can move every pocket of the floor, so the counts are bounded only
// against a runaway number: a write that Apply made must always reach the model.
const count = z.number().int().min(0).max(100_000);

const binSide = <P extends 'width' | 'depth'>(path: P) =>
  z
    .object({
      path: z.literal(path),
      value: z
        .number()
        .min(CUTOUT_CHANGE_LIMITS.BIN_UNITS.min)
        .max(CUTOUT_CHANGE_LIMITS.BIN_UNITS.max)
        .refine((units) => Number.isInteger(units * 2), 'Whole or half units.'),
    })
    .strict();

/** A bin size as propose_design_changes takes it: a width, then a depth. */
export const binRoom = z.tuple([binSide('width'), binSide('depth')]);
export type BinRoom = z.infer<typeof binRoom>;

const roomList = z
  .array(roomChange)
  .min(1)
  .max(4)
  .refine(
    (room) => new Set(room.map((change) => change.path)).size === room.length,
    'Each setting once.'
  )
  .refine(
    (room) =>
      !room.some((change) => change.path === 'cutoutConfig.topOffset') ||
      room.some((change) => change.path === 'height'),
    'The fill top goes with a new height.'
  );

/** What the browser sends back for pocket changes that the reader saw. */
export const proposeCutoutChangesData = z.discriminatedUnion('outcome', [
  z
    .object({
      outcome: z.literal('applied'),
      added: count,
      changed: count,
      removed: count,
      /** The smaller bin that a fit leaves the pockets in, as propose_design_changes takes it. */
      room: binRoom.optional(),
      /** A fit found the bin's own size, so no smaller bin holds the pockets. */
      smallest: z.literal(true).optional(),
      ...designApplied,
    })
    .strict(),
  z
    .object({
      outcome: z.literal('refused'),
      /** The change that the app refused, or null for the changes as a whole. */
      path: z.string().max(120).nullable(),
      reason: z.string().max(400),
      /** The bin settings that would make room for a tool set that does not fit. */
      room: roomList.optional(),
    })
    .strict(),
]);
export type ProposeCutoutChangesData = z.infer<typeof proposeCutoutChangesData>;

export const CUTOUT_CHANGES_DECLINED =
  'The reader chose not to apply these changes, so the design did not change. Do not propose them again in this answer.';
export const CUTOUT_CHANGES_UNAVAILABLE =
  'The app could not prepare these changes: no bin design is open in the bin designer. Open the design with manage_item, and propose the changes after the reader applies that.';

export function formatProposeCutoutChanges(
  data: ProposeCutoutChangesData,
  summary: string,
  board: CutoutBoard = 'floor',
  ownCallOps = false,
  packCall: string | null = null
): string {
  if (data.outcome === 'refused') {
    const where = data.path === null ? 'the changes' : `the change to ${JSON.stringify(data.path)}`;
    if (data.room !== undefined && packCall !== null) {
      return `The app refused ${where}: ${JSON.stringify(data.reason)}. Nothing changed. ${packCall}`;
    }
    if (data.room !== undefined && ownCallOps) {
      return `The app refused ${where}: ${JSON.stringify(data.reason)}. Nothing changed. These changes hold an arrange, align, distribute, center, fit, flip, applyFix or smooth op, which cannot go in the pockets of propose_design_changes. So the room takes two cards: call propose_design_changes with target "open" and set ${JSON.stringify(data.room)} alone, and when the reader applies it, call propose_cutout_changes again with the same changes. Tell the reader that a second card follows.`;
    }
    if (data.room !== undefined) {
      return `The app refused ${where}: ${JSON.stringify(data.reason)}. Nothing changed. To make room, call propose_design_changes with target "open", set ${JSON.stringify(data.room)} and these changes in pockets, so the reader applies both from one card.`;
    }
    return `The app refused ${where}: ${JSON.stringify(data.reason)}. Nothing changed. Fix the changes and call propose_cutout_changes again, or tell the reader what stops them.`;
  }
  const what = board === 'raised' ? 'raised shape' : 'pocket';
  const applied = `The reader applied the ${what} changes (${JSON.stringify(summary)}): ${data.added} added, ${data.changed} changed and ${data.removed} removed. Call read_my_cutouts to see the ${what === 'pocket' ? 'pockets' : 'raised shapes'} as they are now.`;
  const findings = formatDesignApplied(data);
  if (data.smallest === true) {
    return `${applied} The fit found no smaller bin: at these pocket sizes, and the pitch of each repeat, the bin is already the smallest that holds them.${findings}`;
  }
  if (data.room === undefined) return `${applied}${findings}`;
  return `${applied} The pockets now fit a smaller bin. To shrink the bin to it, call propose_design_changes with target "open" and set ${JSON.stringify(data.room)}, if the reader wants that.${findings}`;
}
