import { z } from 'zod';
import type { CutoutShape, GroupOp } from '@/shared/types/bin';

export const RAISED_READER_LIMITS = { SHAPES: 64 } as const;

/** The kinds that stand as a raised shape, as the bin designer's RAISED_SHAPE_KINDS. */
export const RAISED_SHAPES = [
  'rectangle',
  'circle',
  'path',
  'polygon',
  'slot',
  'trapezoid',
] as const satisfies readonly CutoutShape[];

const mm = z.number().min(0).max(10_000);
const position = z.number().min(-10_000).max(10_000);
const GROUP_OPS = [
  'union',
  'subtract',
  'intersect',
  'exclude',
] as const satisfies readonly GroupOp[];

const raisedShape = z
  .object({
    id: z.string().max(64),
    shape: z.enum(RAISED_SHAPES),
    x: position.describe('In mm, from the left inner wall to the lower-left corner.'),
    y: position.describe('In mm, from the front inner wall to the lower-left corner.'),
    width: mm.describe('In mm, before any turn.'),
    depth: mm.describe('In mm on the floor, before any turn.'),
    rotation: z
      .number()
      .min(0)
      .max(360)
      .describe("Clockwise about the shape's center, in degrees."),
    height: mm.describe('How tall it stands above the floor top as built, in mm.'),
    topRound: mm.describe('The round on its top edge, in mm; 0 for a sharp edge.'),
    flare: mm.describe('How far its root widens where it meets the floor, in mm; 0 for none.'),
    hidden: z.boolean().describe('A hidden shape stays stored and builds nothing.'),
    group: z.string().max(64).nullable(),
    groupOp: z.enum(GROUP_OPS).nullable(),
    repeat: z
      .object({
        index: z.number().int().min(1).max(10_000),
        of: z.number().int().min(1).max(10_000),
      })
      .strict()
      .nullable()
      .describe(
        'One copy of a repeated shape, which moves with the shape of the same id: its number and the number of copies.'
      ),
  })
  .strict();
export type RaisedShapeSummary = z.infer<typeof raisedShape>;

export const raisedShapesData = z
  .object({
    stand: z
      .boolean()
      .describe(
        'The bin has a floor for raised shapes, and no floor pattern keeps them off. When false, the stored shapes build nothing.'
      ),
    maxHeightMm: mm.describe('The tallest that a raised shape stands: up to where dividers stop.'),
    total: z.number().int().min(0).max(100_000),
    shapes: z.array(raisedShape).max(RAISED_READER_LIMITS.SHAPES),
  })
  .strict();
export type RaisedShapesData = z.infer<typeof raisedShapesData>;

const quote = (text: string): string => JSON.stringify(text);
const n = (value: number): string => String(Math.round(value * 100) / 100);

function shapeLine(s: RaisedShapeSummary): string {
  const parts = [
    `${s.shape} ${n(s.width)} x ${n(s.depth)} mm at x ${n(s.x)}, y ${n(s.y)}`,
    `${n(s.height)} mm tall`,
    s.rotation === 0 ? '' : `turned ${n(s.rotation)}°`,
    s.topRound > 0 ? `top round ${n(s.topRound)} mm` : '',
    s.flare > 0 ? `root flare ${n(s.flare)} mm` : '',
    s.group === null ? '' : `in group ${quote(s.group)} (${s.groupOp ?? 'union'})`,
    s.hidden ? 'hidden, so not built' : '',
  ].filter((part) => part !== '');
  const copy = s.repeat === null ? '' : ` (copy ${s.repeat.index} of ${s.repeat.of})`;
  return `- id ${quote(s.id)}${copy}: ${parts.join(', ')}.`;
}

/** The lines of a read on the raised shapes, or none when there is nothing to say. */
export function formatRaisedShapes(raised: RaisedShapesData | undefined): string[] {
  if (raised === undefined) return [];
  const count = raised.total === 1 ? '1 raised shape' : `${raised.total} raised shapes`;
  if (!raised.stand) {
    return raised.total === 0
      ? []
      : [
          `The design stores ${count}, but this bin builds none: the raised shapes need a standard bin with a closed floor and no floor pattern. read_my_design names the lock.`,
        ];
  }
  const head = `Raised shapes stand on the floor of this bin, up to ${n(raised.maxHeightMm)} mm above the floor top. Each one's x and y are its lower-left corner in mm, as for a pocket, and a taller height builds at that limit.`;
  if (raised.total === 0) return [head, 'The floor has no raised shapes.'];
  const shown = raised.shapes.length < raised.total ? ` (the first ${raised.shapes.length})` : '';
  return [head, `${count}${shown}:`, ...raised.shapes.map(shapeLine)];
}
