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

const lidText = (mode: TextMode): { surfaceText: SurfaceTextConfig } => ({
  surfaceText: { lidText: 'SCREWS', lidStyle: { mode } },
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
/** A single hole, a joined pair, a repeat and a caption. */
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
    'tray lid with raised text',
    { attachment: 'friction', tray: { ...LID.tray, enabled: true } },
    lidText('emboss')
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

/** A caption on the floor of each kind of pocket, then one beside a pocket and one alone. */
const captionBin = (mode: TextMode): ExtraBin => {
  const pocket = (id: string, x: number, y: number, over: Partial<Cutout>): Cutout =>
    makeCutout({
      id,
      x,
      y,
      width: 24,
      depth: 20,
      label: 'M3',
      engraveLabel: true,
      textAnchor: 'center',
      ...over,
    });
  const split = { a: { x: 0, y: -10 }, b: { x: 0, y: 10 }, cutDepth: 3 };
  const wedge = [corner(86, 48), corner(110, 48), corner(98, 68)];
  return [
    `pocket captions, ${mode}`,
    buildParams({
      width: 4,
      depth: 2,
      height: 3,
      style: 'solid',
      base: { ...BASE, solid: true, stackingLip: false },
      textDefaults: { ...TEXT, mode },
      cutouts: [
        pocket('rectangle', 6, 8, {}),
        pocket('split', 46, 8, { cutDepth: 8, split }),
        pocket('circle', 86, 8, { shape: 'circle' }),
        pocket('polygon', 126, 8, { shape: 'polygon', sides: 6 }),
        pocket('trapezoid', 6, 48, { shape: 'trapezoid' }),
        pocket('slot', 46, 48, { shape: 'slot' }),
        pocket('path', 86, 48, { shape: 'path', path: wedge }),
        pocket('beside', 126, 48, { textAnchor: 'top' }),
        pocket('alone', 60, 30, { shape: 'text', width: 40, depth: 14 }),
      ],
    }),
  ];
};

export const EXTRA_BINS: readonly ExtraBin[] = [
  ...LID_BINS,
  captionBin('engrave'),
  captionBin('emboss'),
  captionBin('flat'),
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
