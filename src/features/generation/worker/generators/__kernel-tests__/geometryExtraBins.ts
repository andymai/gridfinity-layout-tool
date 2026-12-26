/**
 * Designs for `geometrySnapshot` with parts that no catalog scenario has.
 *
 * A gate can turn an option off without an error, and the row then shows a plain
 * part. So run a new design with coverage of the builder that it is here for.
 */
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import { DEFAULT_LID_HINGE_CONFIG, DEFAULT_LID_SLIDE_CONFIG } from '@/shared/types/bin';
import type {
  BinParams,
  Cutout,
  CutoutArrayConfig,
  LidConfig,
  PathPoint,
  SurfaceTextConfig,
  TextMode,
  TextQuarterTurn,
} from '@/shared/types/bin';
import { withSyncedWallDraft } from '@/shared/utils/wallDraft';
import { knifeBlock } from '../scenarios/knifeBlock';
import { buildParams, makeCutout } from './scenarioTypes';

type ExtraBin = readonly [name: string, params: BinParams];

const { base: BASE, lid: LID, textDefaults: TEXT } = DEFAULT_BIN_PARAMS;
const NO_SIDES = { left: 0, right: 0, front: 0, back: 0 };
const ALL_SIDES = { left: true, right: true, front: true, back: true };

function lidBin(name: string, lid: Partial<LidConfig>, over: Partial<BinParams> = {}): ExtraBin {
  return [
    name,
    buildParams({ width: 3, depth: 2, height: 4, lid: { ...LID, enabled: true, ...lid }, ...over }),
  ];
}

const lidText = (
  mode: TextMode,
  lidTextRotation: TextQuarterTurn = 0
): { surfaceText: SurfaceTextConfig } => ({
  surfaceText: { lidText: 'SCREWS', lidStyle: { mode }, lidTextRotation },
});

const ROW_OF_THREE: CutoutArrayConfig = {
  mode: 'grid',
  cols: 3,
  rows: 1,
  pitchX: 10,
  pitchY: 10,
  count: 3,
  radius: 10,
  startAngle: 0,
  rotateToCenter: false,
};
/** A single hole, a joined pair, a repeat and two captions. */
const LID_CUTOUTS = [
  makeCutout({ id: 'slot', x: 8, y: 6, width: 30, depth: 10 }),
  makeCutout({ id: 'bar', x: 8, y: 50, width: 20, depth: 10, groupId: 'pair' }),
  makeCutout({ id: 'end', shape: 'circle', x: 22, y: 48, width: 14, depth: 14, groupId: 'pair' }),
  makeCutout({
    id: 'holes',
    shape: 'circle',
    x: 60,
    y: 52,
    width: 6,
    depth: 6,
    array: ROW_OF_THREE,
  }),
  makeCutout({
    id: 'words',
    shape: 'text',
    x: 60,
    y: 8,
    width: 40,
    depth: 12,
    label: 'BITS',
    engraveLabel: true,
  }),
  makeCutout({
    id: 'turned',
    shape: 'text',
    x: 10,
    y: 21,
    width: 20,
    depth: 12,
    rotation: 30,
    label: 'NO',
    engraveLabel: true,
  }),
];
const L_SHAPE: Partial<BinParams> = {
  width: 2,
  cellMask: { cols: 4, rows: 4, cells: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 1, 1, 0, 0] },
};

const LID_BINS: readonly ExtraBin[] = [
  lidBin('click lid with a stack plate', { stackableTop: true, separateStackPlate: true }),
  lidBin('stackable lid with magnet holes', { stackableTop: true, magnetHoles: true }),
  lidBin(
    'lid with a stacking rim and text',
    { stackableTop: true, stackLipOnly: true },
    lidText('engrave')
  ),
  ...(['chamfer', 'reveal', 'scallop'] as const).map((mode) =>
    lidBin(`lid with a ${mode} grip`, {
      grip: { ...LID.grip, mode, sides: ALL_SIDES, binDip: mode === 'scallop' },
    })
  ),
  lidBin(
    'tray lid with raised text on its side',
    { attachment: 'friction', tray: { ...LID.tray, enabled: true } },
    lidText('emboss', 90)
  ),
  lidBin(
    'filled lid with cutouts and flat text',
    { attachment: 'friction', fill: true, cutouts: LID_CUTOUTS },
    lidText('flat')
  ),
  lidBin('magnetic lid', { attachment: 'magnetic' }, { width: 2 }),
  lidBin(
    'magnetic lid on a flat base',
    { attachment: 'magnetic' },
    { width: 2, base: { ...BASE, style: 'flat' } }
  ),
  lidBin(
    'filled magnetic lid with edge magnets',
    {
      attachment: 'magnetic',
      fill: true,
      cutouts: LID_CUTOUTS,
      retentionMagnet: { ...LID.retentionMagnet, edgeMagnets: 1 },
    },
    { width: 4 }
  ),
  lidBin(
    'sliding lid with grooves, cutouts and text',
    {
      attachment: 'slide',
      slide: { ...DEFAULT_LID_SLIDE_CONFIG, pull: 'groove' },
      cutouts: LID_CUTOUTS,
    },
    { height: 6, ...lidText('engrave') }
  ),
  lidBin('hinged lid', { attachment: 'hinge', hinge: DEFAULT_LID_HINGE_CONFIG }, { height: 6 }),
  lidBin(
    'tall hinged lid with a magnet catch',
    {
      attachment: 'hinge',
      extraHeightMm: 8,
      hinge: { ...DEFAULT_LID_HINGE_CONFIG, side: 'left', catchMode: 'magnets' },
    },
    { height: 6 }
  ),
  lidBin(
    'custom shape lid with grips and magnet holes',
    {
      stackableTop: true,
      magnetHoles: true,
      grip: { ...LID.grip, mode: 'scallop', sides: ALL_SIDES, binDip: true },
    },
    L_SHAPE
  ),
  lidBin(
    'custom shape lid with a stacking rim',
    { stackableTop: true, stackLipOnly: true },
    L_SHAPE
  ),
];

const corner = (x: number, y: number): PathPoint => ({
  x,
  y,
  handleIn: null,
  handleOut: null,
  symmetric: false,
});
const square = (x0: number, y0: number, x1: number, y1: number): PathPoint[] => [
  corner(x0, y0),
  corner(x1, y0),
  corner(x1, y1),
  corner(x0, y1),
];

/** One pocket or one group, in mm from the corner of its cell. */
type CaptionCell = readonly Partial<Cutout>[];

/** Moves a caption from the middle of its pocket. */
const at = (x: number, y: number): Partial<Cutout> => ({ textOffset: { x, y } });
const steppedAt = (cutDepth: number): Partial<Cutout> => ({
  split: { a: { x: 0, y: -10 }, b: { x: 0, y: 10 }, cutDepth },
});
const STEPPED_ACROSS: Partial<Cutout> = {
  split: { a: { x: 10, y: -8 }, b: { x: -8, y: 10 }, cutDepth: 3 },
};
/** The step cuts off one corner of the letter. */
const steppedAtCorner = (x: number, y: number): Partial<Cutout> => ({
  label: 'H',
  split: { a: { x, y: 0 }, b: { x: 0, y }, cutDepth: 3 },
});
/** The middle of the caption is behind the step, and all of its ink in front of it. */
const inkInFront = (cutDepth: number): Partial<Cutout> => ({
  label: '__',
  split: { a: { x: -10, y: -0.7 }, b: { x: 10, y: -0.7 }, cutDepth },
});
const PAST_THE_FLOOR = 50;
const WEDGE: Partial<Cutout> = {
  shape: 'path',
  path: [corner(0, 0), corner(24, 0), corner(12, 16)],
};
const ISLAND: Partial<Cutout> = {
  shape: 'path',
  path: square(0, 0, 24, 16),
  holes: [square(6, 2, 18, 14)],
};

/** The last four cells of a full bin have the back wall behind them. */
const CAPTION_CELLS: Readonly<Record<string, readonly CaptionCell[]>> = {
  'pocket captions': [
    [{}],
    [{ cutDepth: 8, ...steppedAt(3) }],
    [{ shape: 'circle' }],
    [{ shape: 'polygon', sides: 6 }],
    [{ shape: 'trapezoid' }],
    [{ shape: 'slot' }],
    [WEDGE],
    [{ shape: 'text' }],
    [{ textAnchor: 'top' }],
    // Too tall for the room between the pocket and the back wall.
    [{ textAnchor: 'top', textStyle: { sizeMode: 'fixed', fixedSize: 9 }, ...at(0, -9) }],
    [{ textStyle: { mode: 'through-cut' } }],
    // No room at all behind the pocket, so the caption is left out.
    [{ textAnchor: 'top', y: 10 }],
  ],
  'turned captions': [
    [{ shape: 'text', rotation: 30, textStyle: { sizeMode: 'auto', fixedSize: 4 } }],
    [{ textAngle: 45 }],
    // On the floor only when the pocket's own turn counts, in the right direction.
    [{ width: 28, depth: 10, rotation: 30, textAngle: 20, ...at(9.5, -5.5) }],
    [{ width: 28, depth: 10, rotation: 30, ...at(-9.5, 9.5) }],
    [{ width: 28, rotation: 30, ...steppedAt(3) }],
    [{ width: 28, ...steppedAt(3), ...at(8, 0) }],
    // Taller than the shallow side is deep.
    [{ ...steppedAt(1), textStyle: { depth: 1.5 } }],
    // The step crosses the box of the letter, but no stroke of it.
    [{ ...STEPPED_ACROSS, label: 'L' }],
    // The room of a copy is too small for the last caption, which is left out.
    [{ width: 8, array: { ...ROW_OF_THREE, pitchX: 9, labels: ['A1', 'B2', 'WASHER'] } }],
    // One caption over two pockets of a repeat.
    [{ x: 12, width: 8, label: 'WASHER', array: { ...ROW_OF_THREE, pitchX: 9 } }],
    // On the fill only when the pocket's own turn counts, in the right direction.
    [{ x: 12, y: 8, width: 28, depth: 10, rotation: 30, ...at(-15, 6.5) }],
  ],
  'captions on a step': [
    [steppedAtCorner(2, 2)],
    [steppedAtCorner(-2, 2)],
    [steppedAtCorner(-2, -2)],
    [steppedAtCorner(2, -2)],
    [inkInFront(3)],
    [inkInFront(PAST_THE_FLOOR)],
    // Only on the side that has no floor for text.
    [{ cutDepth: PAST_THE_FLOOR, ...steppedAt(5), ...at(-7, 0) }],
    [{ cutDepth: PAST_THE_FLOOR, ...steppedAt(PAST_THE_FLOOR - 1) }],
    // On the fill beside the pocket.
    [{ x: 12, ...steppedAt(3), ...at(-17, 0) }],
  ],
  // A caption that is wider than its pocket shows on the fill beside it. Each letter
  // touches the fill, because a raised one over the opening alone would float.
  'captions over special floors': [
    [{ x: 10, width: 4, depthMode: 'through', label: 'WASHER' }],
    [{ depthMode: 'through', ...at(0, 11) }],
    [{ cutDepth: PAST_THE_FLOOR }],
    [{ cutDepth: PAST_THE_FLOOR, ...steppedAt(5), ...at(-2, 0) }],
    [{ ...steppedAt(PAST_THE_FLOOR), ...at(-2, 0) }],
    [{ x: 10, width: 4, leanDeg: 20, label: 'WASHER' }],
    [{ x: 10, width: 4, cradle: true, label: 'WASHER' }],
    [
      { groupId: 'ring', groupOp: 'subtract', engraveLabel: false },
      { groupId: 'ring', groupOp: 'subtract', shape: 'circle', x: 6, y: 2, width: 12, zIndex: 1 },
    ],
    [
      { groupId: 'joined', groupOp: 'union' },
      { groupId: 'joined', groupOp: 'union', x: 18, y: 4, width: 12, engraveLabel: false },
    ],
    [ISLAND],
    // Over the strip that the clearance takes from the island.
    [{ ...ISLAND, clearance: 1, ...at(5.5, 0) }],
  ],
  // Inside the box of the pocket, but outside its outline.
  'captions near a corner': [
    [{ shape: 'slot', ...at(10.5, 6.5) }],
    [{ cornerRadius: 8, ...at(10.5, 6.5) }],
    [{ shape: 'knifeSlot', ...at(10.5, 6.5) }],
    [{ shape: 'circle', ...at(9, 6) }],
    [{ shape: 'polygon', sides: 3, ...at(9, 0) }],
    [{ shape: 'trapezoid', ...at(11, 7) }],
    [{ ...WEDGE, ...at(10, 6) }],
  ],
  // All but the last three are inside the outline.
  'captions near an edge': [
    [{ shape: 'slot', ...at(8, 3) }],
    [at(10.5, 6.5)],
    [{ cornerRadius: 4, ...at(10.5, 0) }],
    [{ cornerRadius: 4, ...at(0, 6.5) }],
    // A radius that is too large for the pocket, by its depth and by its width.
    [{ cornerRadius: 20, ...at(8.5, 5) }],
    [{ width: 12, depth: 20, cornerRadius: 20, ...at(4, 7) }],
    [{ shape: 'circle', ...at(6, 4) }],
    [{ shape: 'polygon', ...at(9, 0) }],
    // With no usable outline the pocket is the whole box.
    [{ shape: 'path', path: [], ...at(10.5, 6.5) }],
    // On the fill beside the pocket.
    [{ y: 8, ...at(0, -12) }],
    [{ shape: 'path', path: [], x: 12, ...at(-17, 0) }],
    [{ shape: 'path', path: [], y: 8, ...at(0, -12) }],
  ],
};

function captionBin(name: string, cells: readonly CaptionCell[], mode: TextMode): ExtraBin {
  const cutouts = cells.flatMap((parts, i) => {
    const left = 5 + 41 * (i % 4);
    const front = 4 + 26 * Math.floor(i / 4);
    const move = (points: readonly PathPoint[]): PathPoint[] =>
      points.map((p) => corner(p.x + left, p.y + front));
    return parts.map(({ x = 0, y = 0, path, holes, ...part }, j) =>
      makeCutout({
        id: `${i}-${j}`,
        width: 24,
        depth: 16,
        label: 'M3',
        engraveLabel: true,
        textAnchor: 'center',
        ...part,
        x: left + x,
        y: front + y,
        ...(path ? { path: move(path) } : {}),
        ...(holes ? { holes: holes.map(move) } : {}),
      })
    );
  });
  return [
    `${name}, ${mode}`,
    buildParams({
      width: 4,
      depth: 2,
      height: 3,
      style: 'solid',
      base: { ...BASE, solid: true, stackingLip: false },
      textDefaults: { ...TEXT, mode, fixedSize: 5 },
      cutouts,
    }),
  ];
}

const CAPTION_BINS: readonly ExtraBin[] = Object.entries(CAPTION_CELLS).flatMap(([name, cells]) =>
  (['engrave', 'emboss', 'flat'] as const).map((mode) => captionBin(name, cells, mode))
);

export const EXTRA_BINS: readonly ExtraBin[] = [
  ...LID_BINS,
  ...CAPTION_BINS,
  [
    'wall and floor text',
    buildParams({
      width: 2,
      depth: 2,
      height: 4,
      surfaceText: {
        walls: { front: 'FRONT', back: 'BACK' },
        wallFaces: { back: 'inside' },
        floorText: 'FLOOR',
      },
    }),
  ],
  [
    'raised wall text, and floor text on its side',
    buildParams({
      width: 2,
      depth: 1,
      height: 4,
      textDefaults: { ...TEXT, mode: 'emboss' },
      surfaceText: {
        walls: { left: 'LEFT', right: 'RIGHT' },
        floorText: 'FLOOR',
        floorTextRotation: 90,
      },
    }),
  ],
  ['knife rest', buildParams({ ...knifeBlock[1].params, knifeRest: { enabled: true } })],
  [
    'slanted with an end support',
    buildParams({
      width: 1,
      depth: 2,
      height: 6,
      base: { ...BASE, stackingLip: false },
      slant: { angleDeg: 45, side: 'back', endSupport: true },
    }),
  ],
  [
    'drafted wall',
    withSyncedWallDraft(
      buildParams({
        width: 2,
        depth: 2,
        overhang: {
          ...NO_SIDES,
          enabled: true,
          taper: {
            ...NO_SIDES,
            enabled: true,
            profile: 'draft',
            bandHeight: 0,
            angleDeg: { ...NO_SIDES, right: 8 },
          },
        },
      })
    ),
  ],
];
