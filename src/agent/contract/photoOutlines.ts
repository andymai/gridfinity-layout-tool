import { z } from 'zod';
import { CUTOUT_CHANGE_LIMITS } from './cutoutChanges';

export { PHOTO_TRACE_REF } from './photoScanRef';

export const READ_PHOTO_OUTLINES = 'read_photo_outlines';

export const PHOTO_OUTLINE_LIMITS = {
  TOOLS: 12,
  FOUND: 1000,
  SIZE_MM: 10_000,
  HOLES: 64,
  EDGE_PX: 8192,
} as const;

const toolId = z.string().regex(/^t\d{1,2}$/);

/** The outline with the longest side, for a reader who gives a length before any read named the outlines. */
export const LONGEST_TOOL = 'longest';

export const readPhotoOutlinesInput = z
  .object({
    known: z
      .object({
        tool: z
          .string()
          .regex(/^(?:t\d{1,2}|longest)$/)
          .describe(
            'The id of an outline from an earlier read, such as t3, or longest for the outline with the longest side.'
          ),
        longMm: z
          .number()
          .min(1)
          .max(CUTOUT_CHANGE_LIMITS.SIZE_MM)
          .describe('The real length of the long side of that tool, in mm.'),
      })
      .strict()
      .optional()
      .describe(
        'The real size of one tool, as the reader gave it. The read scales every outline of the photo by it, for this read only.'
      ),
  })
  .strict();
export type KnownLength = NonNullable<z.infer<typeof readPhotoOutlinesInput>['known']>;

const PHOTO_KEY = /^[0-9a-f]{6}$/;

export const PHOTO_SCALES = [
  'paper',
  'card',
  'sheet',
  'baseplate',
  'strip',
  'ruler',
  'given',
] as const;

const percent = z.number().min(0).max(100);
const box = z
  .tuple([percent, percent, percent, percent])
  .describe('Left, top, right and bottom, in percent of the photo.');
const mm = z.number().min(0).max(PHOTO_OUTLINE_LIMITS.SIZE_MM);
const edge = z.number().int().min(1).max(PHOTO_OUTLINE_LIMITS.EDGE_PX);
// The long side of a turned outline can be the diagonal of the photo.
const px = z
  .number()
  .int()
  .min(0)
  .max(2 * PHOTO_OUTLINE_LIMITS.EDGE_PX);

const scale = z
  .object({
    kind: z.enum(PHOTO_SCALES),
    box: box.optional().describe('Where the card or the paper lies in the photo.'),
    area: z
      .number()
      .min(0)
      .max(100)
      .optional()
      .describe('How much of the photo the card covers, in percent.'),
    paperMm: z.tuple([mm, mm]).optional().describe('The long and the short side of the paper.'),
    tool: toolId.optional().describe('The outline whose length the reader gave.'),
    longMm: mm.optional().describe('The length that the reader gave for that outline.'),
  })
  .strict()
  .refine(
    (found) =>
      (found.kind === 'given') === (found.tool !== undefined) &&
      (found.kind === 'given') === (found.longMm !== undefined)
  );

const tool = z
  .object({
    id: toolId,
    longPx: px,
    shortPx: px,
    longMm: mm.optional(),
    shortMm: mm.optional(),
    box,
    holes: z.number().int().min(0).max(PHOTO_OUTLINE_LIMITS.HOLES),
    cutAtSheet: z.literal(true).optional(),
  })
  .strict()
  .refine((one) => (one.longMm === undefined) === (one.shortMm === undefined));

const photo = z
  .object({
    widthPx: edge,
    heightPx: edge,
    // A page that kept the outlines sends the key that names them. An older page sends none.
    key: z.string().regex(PHOTO_KEY).optional(),
    scale: scale.nullable(),
    tools: z.array(tool).min(1).max(PHOTO_OUTLINE_LIMITS.TOOLS),
    found: z.number().int().min(1).max(PHOTO_OUTLINE_LIMITS.FOUND),
  })
  .strict()
  .refine((data) => data.found >= data.tools.length)
  .refine((data) =>
    data.tools.every((one) => (one.longMm === undefined) === (data.scale === null))
  );

export const readPhotoOutlinesData = z
  .object({
    photo: photo.nullable(),
    missing: z.enum(['noPhoto', 'noTool', 'failed', 'unknownTool']).optional(),
    // The GPU trace server of the app, where it is on. A page with no such server sends none.
    server: z.enum(['used', 'failed', 'noTool', 'unasked']).optional(),
    // What `server` tells of: an AI model that outlines the photo of the question. Absent: the GPU server.
    by: z.literal('model').optional(),
    // The trace is the reader's own scan, as they left it in the scan review.
    reviewed: z.literal(true).optional(),
  })
  .strict()
  .refine((data) => (data.photo === null) === (data.missing !== undefined));
export type ReadPhotoOutlinesData = z.infer<typeof readPhotoOutlinesData>;
export type PhotoTool = z.infer<typeof tool>;
export type PhotoScale = z.infer<typeof scale>;

const UNSEEN = 'The reader does not see it, so give the sizes that matter in your answer.';
const FRAME = `A trace of the reader's own photo, which the app made on their device. ${UNSEEN}`;
const SERVER_FRAME = `A trace of the reader's own photo, which the GPU server of the app made from the photo at its full size, as the reader's setting allows. ${UNSEEN}`;

const REVIEWED_FRAME = `The trace of the reader's own scan of this photo, as the reader left it in the scan review of the app. The reader can have taken outlines out there, so the photo can show things that this list leaves out on purpose. ${UNSEEN}`;

const SETTING = 'Sharper tool outlines, in Settings, Privacy';

const MODEL_FRAME = `A trace of the reader's own photo: an AI model outlined the tools by eye in the photo of this question, and the app moved each outline onto the tool's edge, as the reader's setting allows. ${UNSEEN}`;
const MODEL_SETTING = 'Trace with AI, in Settings, Privacy';

function frameOf({ reviewed, server, by }: ReadPhotoOutlinesData): string {
  if (reviewed) return REVIEWED_FRAME;
  if (server !== 'used') return FRAME;
  return by === 'model' ? MODEL_FRAME : SERVER_FRAME;
}

function modelLine({ server, photo: traced }: ReadPhotoOutlinesData): string[] {
  switch (server) {
    case 'failed':
      return [
        `The reader's setting (${MODEL_SETTING}) allows an AI model to outline the tools, which finds tools that the device misses, but it gave no trace now. So this is the trace of the device. For the model's trace, the reader can send the photo again with a new question.`,
      ];
    case 'noTool':
      return [
        traced === null
          ? 'An AI model looked at the photo too, and it found no tool.'
          : 'An AI model looked at the photo too and found no tool, so each outline here is in doubt.',
      ];
    case 'unasked':
      return [
        `An AI model can outline the tools in a photo, and it finds tools that this trace misses. It is off for this reader. Tell the reader about it when the app found no tool or an outline is in doubt: with ${MODEL_SETTING}, set to Do not ask, the app sends the photo of a question through this site to the AI model, and neither keeps a copy. The trace is part of the question and costs no other. It needs the photo with a new question: a new read of this photo does not use the model.`,
      ];
    default:
      return [];
  }
}

function serverLine(data: ReadPhotoOutlinesData): string[] {
  if (data.by === 'model') return modelLine(data);
  const { server, photo: traced } = data;
  switch (server) {
    case 'failed':
      return [
        `The reader's setting (${SETTING}) allows the GPU server of the app, which draws sharper outlines, but the server gave no trace now. So this is the trace of the device. For a sharper one, the reader can send the photo again later.`,
      ];
    case 'noTool':
      return [
        traced === null
          ? 'The GPU server of the app looked at the photo too, and it found no tool.'
          : 'The GPU server of the app looked at the photo too and found no tool, so each outline here is in doubt.',
      ];
    case 'unasked':
      return [
        `The GPU server of the app draws sharper outlines, and it finds tools that this trace misses. It is off for this reader. Tell the reader about it when the app found no tool or an outline is in doubt: with ${SETTING}, set to Always, the app sends each tool photo to that server, which keeps no copy. After that, a new read of this photo uses the server.`,
      ];
    default:
      return [];
  }
}

const MISSING: Record<NonNullable<ReadPhotoOutlinesData['missing']>, string> = {
  noPhoto:
    'This page holds no photo of this chat, for example after a reload. Ask the reader to send the photo again.',
  noTool:
    'The app found no tool in the photo. A plain background that contrasts with the tool, even light and a view from straight above help. Ask the reader for the sizes, or for another photo.',
  failed:
    'The app could not trace the photo in this browser. Ask the reader for the sizes of the tool.',
  unknownTool:
    'The photo has no outline with the id that known named, so the app scaled nothing. Read the outlines again without known, and give known an id from that read.',
};

const NO_SCALE_WAY =
  'ask the reader for the real length of one tool, and read the outlines again with known: that outline id and that length';
const RULER_WAY =
  'A ruler or a tape measure in the photo gives no scale that the app reads. Take no scale from its outlines: the trace often cuts it into pieces, and a ruler is longer than its marks. Trace a photo in the cutout editor reads it: Draw a ruler marks a known length on it, and the Ask AI button there sends the scan with that scale (read_page /cutouts/photo-trace).';

const place = ([left, top, right, bottom]: readonly number[]): string =>
  `left ${Math.round(left)}%, top ${Math.round(top)}%, right ${Math.round(right)}%, bottom ${Math.round(bottom)}%`;
const at = (found: PhotoScale): string => (found.box ? `, at ${place(found.box)}` : '');
const tenth = (value: number): string => String(Math.round(value * 10) / 10);

// A find this wide or this tall, in percent of the photo, is the surface under the tools more often than a tool or a card.
const WIDE_SPAN = 80;
const spans = ([left, top, right, bottom]: readonly number[]): [number, number] => [
  right - left,
  bottom - top,
];

function scaleLine(found: PhotoScale): string {
  switch (found.kind) {
    case 'paper': {
      const read = found.paperMm
        ? `, which the app read as ${tenth(found.paperMm[0])} x ${tenth(found.paperMm[1])} mm`
        : '';
      return `The mm sizes use the sheet of paper under the tools${at(found)}${read}. If the sheet has another size, the mm sizes are wrong by that ratio.`;
    }
    case 'card': {
      const wide = found.box !== undefined && spans(found.box).some((side) => side >= WIDE_SPAN);
      const doubt = wide
        ? ' That place spans almost all of the photo, which a card next to tools does not, so it is probably a wrong find.'
        : '';
      return `The mm sizes use a bank card that the app found in the photo${at(found)}.${doubt} Look at that place. If it shows no bank card, the mm sizes are wrong: ${NO_SCALE_WAY}.`;
    }
    case 'sheet':
      return 'The mm sizes use the calibration sheet in the photo.';
    case 'baseplate':
      return 'The mm sizes use the baseplate grid in the photo.';
    case 'strip':
      return 'The mm sizes use the measuring strip in the photo.';
    case 'ruler':
      return 'The mm sizes use a length that the reader marked in the photo.';
    case 'given': {
      const named = found.tool ?? 'one outline';
      const length =
        found.longMm === undefined ? '' : `: ${tenth(found.longMm)} mm on its long side`;
      return `The mm sizes use the length that the reader gave for ${named}${length}. Each other outline is scaled by the same ratio. In the answer, name ${named} as the outline that you scaled by, and give the new size of each tool.`;
    }
  }
}

const SCALE_NAMES: Record<PhotoScale['kind'], string> = {
  paper: 'the sheet of paper under the tools',
  card: 'a bank card that it found in the photo',
  sheet: 'the calibration sheet in the photo',
  baseplate: 'the baseplate grid in the photo',
  strip: 'the measuring strip in the photo',
  ruler: 'a length that the reader marked in the photo',
  given: 'the length that the reader gave for one tool',
};

type TracedPhoto = NonNullable<ReadPhotoOutlinesData['photo']>;

const overPocket = (one: PhotoTool): boolean => (one.longMm ?? 0) > CUTOUT_CHANGE_LIMITS.SIZE_MM;

// A tool for a pocket in a bin is longer than this, so a scale that makes every outline shorter is wrong.
const LEAST_TOOL_MM = 10;
// A bank card next to tools covers less of the photo than this, in percent.
const MOST_CARD_AREA = 50;

type ScaleProblem = 'overPocket' | 'wideCard' | 'tooSmall';

function scaleProblem(traced: TracedPhoto | null): ScaleProblem | null {
  if (traced === null || traced.scale === null || traced.scale.kind === 'given') return null;
  if (traced.tools.some(overPocket)) return 'overPocket';
  const { kind, box: found, area } = traced.scale;
  // A turned card fills less of the photo than the box around it.
  const covered = area ?? (found === undefined ? 0 : spans(found).reduce((a, b) => (a * b) / 100));
  if (kind === 'card' && covered > MOST_CARD_AREA) return 'wideCard';
  // An open tab with an older app lists the largest outlines by area only, so the longest tool can be missing.
  if (traced.found > traced.tools.length) return null;
  const longest = Math.max(...traced.tools.map((one) => one.longMm ?? Number.POSITIVE_INFINITY));
  return longest < LEAST_TOOL_MM ? 'tooSmall' : null;
}

export function photoScaleWrong(traced: TracedPhoto | null): boolean {
  return scaleProblem(traced) !== null;
}

const OVER_POCKET = ` With the length that the reader gave, it measures more than ${CUTOUT_CHANGE_LIMITS.SIZE_MM} mm, which no tool in a bin does, so it is no tool: size no pocket from it.`;

const WRONG_BECAUSE: Record<ScaleProblem, string> = {
  overPocket: `with it, an outline measures more than ${CUTOUT_CHANGE_LIMITS.SIZE_MM} mm, which no tool in a bin does`,
  wideCard: 'that place covers more than half of the photo, which a card next to tools does not',
  tooSmall: `with it, the largest outline measures under ${LEAST_TOOL_MM} mm, which a tool for a pocket in a bin does not`,
};

function wrongScaleLine(
  found: PhotoScale,
  problem: ScaleProblem,
  widthPx: number,
  heightPx: number
): string {
  return `The app took the scale from ${SCALE_NAMES[found.kind]}${at(found)}. That scale is wrong: ${WRONG_BECAUSE[problem]}, so the sizes here are in pixels of the photo as traced (${widthPx} x ${heightPx} px). To get mm, ${NO_SCALE_WAY}.`;
}

export interface PhotoScaleFacts {
  readonly kind: PhotoScale['kind'] | null;
  readonly box: readonly number[] | null;
  readonly mmPerPx: number | null;
  readonly capped: number;
  readonly wrong: boolean;
}

export function photoScaleFacts(data: ReadPhotoOutlinesData): PhotoScaleFacts | null {
  const traced = data.photo;
  if (traced === null) return null;
  const largest = traced.tools.reduce((top, one) => (one.longPx > top.longPx ? one : top));
  return {
    kind: traced.scale?.kind ?? null,
    box: traced.scale?.box ?? null,
    mmPerPx:
      largest.longMm === undefined || largest.longPx === 0 ? null : largest.longMm / largest.longPx,
    capped: traced.tools.filter((one) => (one.longMm ?? 0) >= PHOTO_OUTLINE_LIMITS.SIZE_MM).length,
    wrong: photoScaleWrong(traced),
  };
}

/**
 * An outline over almost all of the photo is probably the surface under the tools. A thin tool
 * from corner to corner has the same box, so the sides of the outline count too.
 */
export const coversPhoto = (
  { box: found, longPx, shortPx }: Pick<PhotoTool, 'box' | 'longPx' | 'shortPx'>,
  { widthPx, heightPx }: Pick<TracedPhoto, 'widthPx' | 'heightPx'>
): boolean =>
  spans(found).every((side) => side >= WIDE_SPAN) && longPx * shortPx >= (widthPx * heightPx) / 2;

function toolLine(found: PhotoTool, traced: TracedPhoto, wrong: boolean): string {
  const pixels = `${found.longPx} x ${found.shortPx} px`;
  const over = !wrong && overPocket(found);
  const sides =
    wrong || over || found.longMm === undefined || found.shortMm === undefined
      ? pixels
      : `${tenth(found.longMm)} x ${tenth(found.shortMm)} mm (${pixels})`;
  const background = coversPhoto(found, traced)
    ? ' It covers almost all of the photo, so it is probably the surface under the tools and not a tool.'
    : '';
  const holes = found.holes > 0 ? ` ${found.holes} ${found.holes === 1 ? 'hole' : 'holes'}.` : '';
  const cut = found.cutAtSheet
    ? ' It runs past the edge of the paper, so the outline stops there and the size is too small.'
    : '';
  return `- ${found.id}: ${sides}. In the photo: ${place(found.box)}.${background}${over ? OVER_POCKET : ''}${holes}${cut}`;
}

type PocketScale = 'photo' | 'given' | 'none';

const POCKET_LENGTH: Record<PocketScale, string> = {
  photo:
    'Give lengthMm, the real length of the long side in mm, only when the reader measured the tool or the scale is wrong.',
  given:
    'These sizes use the length that the reader gave, so give each pocket lengthMm: the long side of its tool from this read, in mm.',
  none: 'These outlines have no scale, so also give lengthMm, the real length of the long side of the tool in mm.',
};

function pocketScale(found: PhotoScale | null, wrong: boolean): PocketScale {
  if (found === null || wrong) return 'none';
  return found.kind === 'given' ? 'given' : 'photo';
}

function pocketLine(key: string, scale: PocketScale): string {
  const length = POCKET_LENGTH[scale];
  return `To cut a pocket with the outline of a tool, give propose_cutout_changes a new pocket of shape path with trace "${key}.<id>", such as "${key}.t1". The pocket takes the outer outline, turned so that its long side lies along x. It starts with the fit that the editor gives a scanned outline: a small clearance around the tool and an entry chamfer. Give clearance or chamferWidth only when the reader wants another fit. ${length} read_my_cutouts gives the size of the floor. When the floor is too small for the pocket, propose_design_changes can make the bin bigger and add the pocket in its pockets list, in one call.`;
}

export function formatReadPhotoOutlines(data: ReadPhotoOutlinesData): string {
  const frame = frameOf(data);
  if (data.photo === null) {
    return [frame, MISSING[data.missing ?? 'failed'], ...serverLine(data)].join('\n');
  }
  const traced = data.photo;
  const { scale: found, tools, found: count, widthPx, heightPx, key } = traced;
  const shown = tools.length < count ? ` (${tools.length} shown)` : '';
  const problem = scaleProblem(data.photo);
  const wrong = problem !== null;
  return [
    frame,
    ...serverLine(data),
    found === null
      ? `The photo shows nothing that gives a scale, so the sizes are in pixels of the photo as traced (${widthPx} x ${heightPx} px). To get mm, ${NO_SCALE_WAY}. That holds for a photo from straight above. Ask for that length one time only in this chat: when the reader does not know it, a sheet of paper under the tools gives the scale in a new photo. ${RULER_WAY}`
      : problem !== null
        ? wrongScaleLine(found, problem, widthPx, heightPx)
        : scaleLine(found),
    `${count} ${count === 1 ? 'outline' : 'outlines'}${shown}, each with the long and the short side of the tool as it lies:`,
    ...tools.map((one) => toolLine(one, traced, wrong)),
    'Match each outline to a tool that you see in the photo, by its place. An outline that covers only a part of a tool, or its shadow, or the surface, is a wrong trace: say so, and do not size a pocket from it. A thick tool reads a little larger than it is, because the camera sees its sides. The sizes come from one photo, so tell the reader to check them against the real tool before a print. In the answer, name each outline id with its tool, such as "t1, the scraper": a later question sees the photo only after a call to see_photo.',
    ...(key === undefined ? [] : [pocketLine(key, pocketScale(found, wrong))]),
  ].join('\n');
}
