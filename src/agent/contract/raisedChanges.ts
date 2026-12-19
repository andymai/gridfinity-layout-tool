import { z } from 'zod';
import { CUTOUT_CHANGE_LIMITS } from './cutoutChangeLimits';

/** The lists of the floor that propose_cutout_changes changes. */
export const CUTOUT_BOARDS = ['floor', 'raised'] as const;
export type CutoutBoard = (typeof CUTOUT_BOARDS)[number];

/** The fields of a raised shape that a change sets, as read_my_cutouts names them. */
export const RAISED_FIELDS = [
  'x',
  'y',
  'width',
  'depth',
  'rotation',
  'height',
  'hidden',
  'sides',
  'taper',
] as const;
export type RaisedField = (typeof RAISED_FIELDS)[number];

/** The options of a raised shape, each with the pocket option whose rule writes it. */
export const RAISED_OPTIONS = {
  topRound: 'scoop',
  flare: 'chamferWidth',
  flareProfile: 'entryProfile',
  cornerRadius: 'cornerRadius',
  repeat: 'repeat',
} as const;
export type RaisedOption = keyof typeof RAISED_OPTIONS;

export const isRaisedOption = (field: string): field is RaisedOption =>
  Object.hasOwn(RAISED_OPTIONS, field);

/** The shapes that a change adds as a raised shape. */
export const NEW_RAISED_SHAPES = ['rectangle', 'circle', 'slot', 'polygon', 'trapezoid'] as const;

const { POSITION_MM, SIZE_MIN_MM, SIZE_MM, DEPTH_MIN_MM, DEPTH_MM, TAPER, POLYGON_SIDES } =
  CUTOUT_CHANGE_LIMITS;
const mm = (max: number, min = 0) => z.number().min(min).max(max);

/** A new raised shape, as `new.<n>` takes it on board raised. The rules hold each option to its shape. */
export const newRaisedShape = z
  .object({
    shape: z.enum(NEW_RAISED_SHAPES),
    x: mm(POSITION_MM, -POSITION_MM),
    y: mm(POSITION_MM, -POSITION_MM),
    width: mm(SIZE_MM, SIZE_MIN_MM),
    depth: mm(SIZE_MM, SIZE_MIN_MM),
    rotation: z.number().min(0).lt(360).optional(),
    height: mm(DEPTH_MM, DEPTH_MIN_MM).optional(),
    sides: z.number().int().min(POLYGON_SIDES.min).max(POLYGON_SIDES.max).optional(),
    taper: z.number().min(-TAPER).max(TAPER).optional(),
    topRound: mm(DEPTH_MM).optional(),
    flare: mm(CUTOUT_CHANGE_LIMITS.CHAMFER_MM).optional(),
    flareProfile: z.enum(['chamfer', 'round']).optional(),
    cornerRadius: mm(SIZE_MM / 2).optional(),
    repeat: z.unknown().optional(),
  })
  .strict();
export type NewRaisedShape = z.infer<typeof newRaisedShape>;

/** The height of a raised shape that a change adds without one, as the editor places it. */
export const NEW_RAISED_HEIGHT_MM = 5;

export const RAISED_BOARD_TEXT = `floor, the default, changes the pockets. raised changes the raised shapes that stand on the floor of a hollow bin, such as pegs, posts and spines, which read_my_cutouts lists with their own ids. On board raised, "new.<n>" with an object adds one: shape (${NEW_RAISED_SHAPES.join(', ')}), x, y, width and depth in mm, and optional rotation, height (mm above the floor top, ${NEW_RAISED_HEIGHT_MM} when left out, up to the limit that read_my_cutouts names), sides, taper and the options. "<id>" with null removes one. "<id>.<field>" sets ${RAISED_FIELDS.join(', ')}, or an option: topRound (mm of round on its top edge), flare (mm that its root widens where it meets the floor), flareProfile (chamfer or round), cornerRadius (mm, a rectangle or a trapezoid) or repeat, as for a pocket. The other heads and options are for pockets only.`;
