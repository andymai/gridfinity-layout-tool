import {
  LID_TIP_SEGMENT_SECONDS,
  LID_TIP_SEGMENTS,
} from '../../src/features/bin-designer/data/featureTips/timing';
import type { FeatureTipId } from '../../src/features/bin-designer/data/featureTips';
import type { LidAttachment } from '../../src/features/bin-designer/types/lid';
import { FPS } from './encode';
import { CLIP_CAMERA, lerpView } from './stage';
import type { Bounds, Camera, ParamOverrides, Stage, ThemeFrames, View } from './stage';

export const easeInOut = (t: number): number => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);

function ramp(n: number, from: number, to: number): number[] {
  return Array.from({ length: n }, (_, i) => from + (to - from) * easeInOut((i + 1) / n));
}

const hold = <T>(frames: number, value: T): T[] => Array.from({ length: frames }, () => value);

export interface TipContext {
  stage: Stage;
  /** The dev server, for tips that drive the designer itself. */
  base: string;
}

export interface Clip {
  frames: ThemeFrames[];
  /** The frame that shows the feature's payoff: the poster, seen before the clip plays. */
  poster: number;
}

export interface Tip {
  id: FeatureTipId;
  color: string;
  capture(ctx: TipContext): Promise<Clip>;
}

interface Step {
  params: ParamOverrides;
  lid?: number;
  /** Label plates shown this far above their seats; see `Stage.setPlateLift`. */
  plates?: number;
}

async function renderRun(stage: Stage, view: View, steps: readonly Step[]): Promise<ThemeFrames[]> {
  const frames: ThemeFrames[] = [];
  let built = '';
  for (const step of steps) {
    const key = JSON.stringify(step.params);
    if (key !== built) {
      await stage.setParams(step.params);
      built = key;
    }
    if (step.lid !== undefined) await stage.setLidOffset(step.lid);
    if (step.plates !== undefined) stage.setPlateLift(step.plates);
    frames.push(await stage.render(view));
  }
  return frames;
}

// Long holds on both ends, so the clip reads as before and after.
async function sweepLoop(
  stage: Stage,
  view: View,
  before: Step,
  grow: readonly Step[],
  after: Step
): Promise<Clip> {
  const held = 21;
  const payoff = 30;
  const out = await renderRun(stage, view, [
    ...hold(held, before),
    ...grow,
    ...hold(payoff, after),
  ]);
  const back = out.slice(held, held + grow.length).reverse();
  return { frames: [...out, ...back], poster: held + grow.length + payoff / 2 };
}

interface Sweep {
  id: FeatureTipId;
  color: string;
  /** The design without the feature. */
  base: ParamOverrides;
  /** The design with the feature at `value`. */
  at: (value: number) => ParamOverrides;
  from: number;
  to: number;
  /** Rounds each swept value, so the frames ask for buildable sizes. */
  step: number;
  camera?: Camera;
  /** The designs paint their own colour zones, so the part is not tinted. */
  zoned?: boolean;
  /** Holds the lid this far above the bin; 0 closes it. */
  lid?: number;
  /** Frames this part of the design at `to`, for a feature too small to read whole. */
  part?: Part;
}

function sweepTip({
  id,
  color,
  base,
  at,
  from,
  to,
  step,
  camera = CLIP_CAMERA,
  zoned = false,
  lid,
  part,
}: Sweep): Tip {
  return {
    id,
    color,
    async capture({ stage }) {
      stage.setTint(zoned ? null : color);
      await stage.setParams(at(to));
      if (lid !== undefined) await stage.setLidOffset(lid);
      const whole = await stage.bounds();
      const view = await stage.fit(camera, part ? partOf(whole, part) : whole);
      const grow = ramp(30, from, to).map((v) => ({
        params: at(Math.round(v / step) * step),
        lid,
      }));
      return sweepLoop(stage, view, { params: base, lid }, grow, { params: at(to), lid });
    },
  };
}

type Span = readonly [number, number];

/** A part of a bin's box, as fractions of each axis (Z is up): a close-up. */
export interface Part {
  x: Span;
  y: Span;
  z: Span;
}

export function partOf(bounds: Bounds, part: Part): Bounds {
  const axis = (i: 0 | 1 | 2, [from, to]: Span): [number, number] => {
    const values = bounds.points.map((p) => p[i]);
    const lo = Math.min(...values);
    const size = Math.max(...values) - lo;
    return [lo + size * from, lo + size * to];
  };
  const xs = axis(0, part.x);
  const ys = axis(1, part.y);
  const zs = axis(2, part.z);
  return {
    points: xs.flatMap((x) =>
      ys.flatMap((y) => zs.map((z): [number, number, number] => [x, y, z]))
    ),
  };
}

interface Fade {
  id: FeatureTipId;
  color: string;
  states: readonly ParamOverrides[];
  camera?: Camera;
  /** Frames this part of the last design, for a feature too small to read whole. */
  part?: Part;
  /** The designs paint their own colour zones, so the part is not tinted. */
  zoned?: boolean;
}

/** For a feature with no value to sweep, where the states crossfade instead. */
function fadeTip({ id, color, states, camera = CLIP_CAMERA, part, zoned = false }: Fade): Tip {
  return {
    id,
    color,
    async capture({ stage }) {
      const last = states.at(-1);
      if (!last || states.length < 2) throw new Error(`${id} needs two states`);
      stage.setTint(zoned ? null : color);
      await stage.setParams(last);
      const whole = await stage.bounds();
      const view = await stage.fit(camera, part ? partOf(whole, part) : whole);
      const shots = await renderRun(
        stage,
        view,
        states.map((params) => ({ params }))
      );
      return crossfade((a, b, t) => stage.blend(a, b, t), shots, id);
    },
  };
}

export async function crossfade(
  blend: (a: ThemeFrames, b: ThemeFrames, t: number) => Promise<ThemeFrames>,
  shots: readonly ThemeFrames[],
  id: string
): Promise<Clip> {
  const fade = 12;
  const holds = [21, ...shots.slice(2).map(() => 15), 48];
  const frames: ThemeFrames[] = [];
  let poster = 0;
  for (const [i, shot] of shots.entries()) {
    const prev = shots[i - 1] as ThemeFrames | undefined;
    if (prev) {
      for (let k = 1; k <= fade; k++) {
        frames.push(await blend(prev, shot, easeInOut(k / fade)));
      }
    }
    const held = holds[i] ?? 0;
    if (i === shots.length - 1) poster = frames.length + Math.floor(held / 2);
    frames.push(...hold(held, shot));
  }
  const end = shots.at(-1);
  const start = shots.at(0);
  if (!end || !start) throw new Error(`${id} rendered nothing`);
  // Stops one step short: the loop's next frame is the first state itself.
  for (let k = 1; k < fade; k++) frames.push(await blend(end, start, easeInOut(k / fade)));
  return { frames, poster };
}

const COMPARTMENTS = { cols: 2, rows: 1, thickness: 1.2, cells: [0, 1] };
const BIN = { width: 2, depth: 2, height: 4 };
// Features on the outside of a bin hide from the raised camera that suits
// the inside, so each of these is shot from where it shows.
const FACING_FRONT_WALL: Camera = { ...CLIP_CAMERA, az: -65, el: 25 };
// Shallow relief shows only on a wall that the key light grazes.
const FACING_LIT_WALL: Camera = { ...CLIP_CAMERA, az: 155, el: 25 };
const TOTE = { width: 3, depth: 2, height: 6 };

const scoops = sweepTip({
  id: 'scoops',
  color: '#2dd4bf',
  base: { ...BIN, compartments: COMPARTMENTS },
  at: (radius) => ({
    ...BIN,
    compartments: COMPARTMENTS,
    scoop: { enabled: true, radius, style: 'curved', side: 'front' },
  }),
  from: 5,
  to: 25,
  step: 0.5,
  // The scoop rises up the front wall's inner face, which faces away from a
  // front camera, so this one clip looks from the back at the same height.
  camera: { ...CLIP_CAMERA, az: CLIP_CAMERA.az + 180 },
});

const handles = sweepTip({
  id: 'handles',
  color: '#fb923c',
  base: TOTE,
  at: (width) => ({ ...TOTE, handles: { enabled: true, width } }),
  from: 20,
  to: 55,
  step: 1,
  camera: FACING_FRONT_WALL,
});

const wallCutouts = sweepTip({
  id: 'wallCutouts',
  color: '#4ade80',
  base: TOTE,
  at: (depth) => ({
    ...TOTE,
    walls: {
      enabled: true,
      front: { enabled: true, width: 60, depth },
      left: { enabled: false },
      right: { enabled: false },
    },
  }),
  from: 15,
  to: 55,
  step: 1,
  camera: { ...CLIP_CAMERA, az: -70, el: 22 },
});

const labelTabs = sweepTip({
  id: 'labelTabs',
  color: '#fbbf24',
  base: { ...BIN, compartments: COMPARTMENTS },
  at: (depth) => ({ ...BIN, compartments: COMPARTMENTS, label: { enabled: true, depth } }),
  from: 6,
  to: 16,
  step: 0.5,
});

const overhang = sweepTip({
  id: 'overhang',
  color: '#818cf8',
  base: BIN,
  at: (mm) => ({ ...BIN, overhang: { enabled: true, front: mm, right: mm, feet: false } }),
  from: 3,
  to: 21,
  step: 1,
  // From below, the feet stay on the grid footprint while the body grows past
  // them; from above, an overhang only reads as a bigger bin.
  camera: { ...CLIP_CAMERA, el: -35 },
});

const slant = sweepTip({
  id: 'slant',
  color: '#a3e635',
  base: BIN,
  at: (angleDeg) => ({ ...BIN, slant: { angleDeg, side: 'front', endSupport: true } }),
  from: 4,
  to: 30,
  step: 1,
  camera: { ...CLIP_CAMERA, az: 0, el: 10 },
});

const pullTab = sweepTip({
  id: 'pullTab',
  color: '#38bdf8',
  base: BIN,
  at: (height) => ({ ...BIN, pullTab: { enabled: true, height, backRecess: true } }),
  from: 4,
  to: 16,
  step: 0.5,
  camera: FACING_FRONT_WALL,
});

/** Lower walls, so more of the floor shows from the raised camera. */
const SHALLOW_BIN = { width: 2, depth: 2, height: 3 };
const FROM_BELOW: Camera = { ...CLIP_CAMERA, el: -50 };
// The palette's saturated colours all belong to earlier tips. Of the rest,
// slate, stone and charcoal render too dark to hold the bin's outline on the
// dark card, so these tips share cloud and carry accents where they have zones.
export const CLOUD = '#e2e8f0';

const LIP_CELLS = ['frontLeft', 'frontRight', 'backRight', 'backLeft'].flatMap((corner) =>
  [0, 1, 2, 3].map((band) => `lip:${corner}:${band}`)
);

function zones(
  body: string,
  accents: { lip?: string; labelTab?: string; text?: string; base?: string } = {}
): Record<string, unknown> {
  const lip = accents.lip ?? body;
  return {
    enabled: true,
    body,
    base: accents.base ?? body,
    scoop: body,
    dividers: body,
    lid: body,
    labelTab: accents.labelTab ?? body,
    text: accents.text ?? body,
    lip: { corners: 1, bands: 1, cells: Object.fromEntries(LIP_CELLS.map((c) => [c, lip])) },
  };
}

// The yellow, deep and narrow bin that people know from a workshop wall.
const HOPPER = {
  width: 2,
  depth: 4,
  height: 7,
  featureColors: zones('#fbbf24', { base: CLOUD }),
};

const lowFront = sweepTip({
  id: 'lowFront',
  color: CLOUD,
  base: HOPPER,
  at: (heightMm) => ({ ...HOPPER, lowFront: { side: 'front', heightMm, angleDeg: 45 } }),
  from: 36,
  to: 13,
  step: 0.5,
  camera: { ...CLIP_CAMERA, az: -62, el: 32 },
  zoned: true,
});

const wallPattern = sweepTip({
  id: 'wallPattern',
  color: CLOUD,
  base: TOTE,
  at: (scale) => ({
    ...TOTE,
    wallPattern: {
      enabled: true,
      pattern: 'honeycomb',
      scale,
      sides: { left: false, right: false, front: true, back: false },
    },
  }),
  from: 0.1,
  to: 0.9,
  step: 0.05,
  camera: FACING_FRONT_WALL,
});

const drainageHoles = sweepTip({
  id: 'drainageHoles',
  color: CLOUD,
  base: SHALLOW_BIN,
  at: (scale) => ({ ...SHALLOW_BIN, floorPattern: { enabled: true, pattern: 'round', scale } }),
  from: 0.3,
  to: 1,
  step: 0.1,
});

// One cell wide, so that each point stays readable at the size of a tip.
const PARTS_TRAY = { ...SHALLOW_BIN, width: 1, depth: 1 };

const SMALL_CRATE = { ...BIN, width: 1, depth: 1, wallThickness: 2 };

const floorTexture = sweepTip({
  id: 'floorTexture',
  color: CLOUD,
  base: PARTS_TRAY,
  at: (scale) => ({ ...PARTS_TRAY, floorTexture: { pattern: 'diamond', scale } }),
  from: 0,
  to: 1,
  step: 0.1,
});

const wallTexture = sweepTip({
  id: 'wallTexture',
  color: CLOUD,
  base: SMALL_CRATE,
  at: (scale) => ({ ...SMALL_CRATE, wallTexture: { pattern: 'diamond', scale } }),
  from: 0,
  to: 1,
  step: 0.1,
  camera: FACING_LIT_WALL,
});

const TEXTURED_LID = { enabled: true, attachment: 'friction', topThicknessMm: 2 };

const lidTexture = sweepTip({
  id: 'lidTexture',
  color: CLOUD,
  base: { ...SHALLOW_BIN, lid: TEXTURED_LID },
  at: (scale) => ({
    ...SHALLOW_BIN,
    lid: { ...TEXTURED_LID, texture: { pattern: 'diamond', scale } },
  }),
  from: 0,
  to: 1,
  step: 0.1,
  lid: 0,
});

const magnetHoles = sweepTip({
  id: 'magnetHoles',
  color: CLOUD,
  base: BIN,
  at: (magnetDiameter) => ({ ...BIN, base: { style: 'magnet', magnetDiameter } }),
  from: 4,
  to: 7,
  step: 0.5,
  camera: FROM_BELOW,
});

const lightweightFloor = fadeTip({
  id: 'lightweightFloor',
  color: CLOUD,
  states: [SHALLOW_BIN, { ...SHALLOW_BIN, base: { lightweight: true } }],
});

const WALL_WORD = 'SCREWS';
const WALL_TEXT_COLORS = zones(CLOUD, { text: '#f59e0b' });

const wallText = sweepTip({
  id: 'wallText',
  color: CLOUD,
  zoned: true,
  base: { ...BIN, featureColors: WALL_TEXT_COLORS },
  at: (letters) => ({
    ...BIN,
    featureColors: WALL_TEXT_COLORS,
    surfaceText: {
      walls: { front: WALL_WORD.slice(0, letters) },
      style: { mode: 'emboss', anchor: 'center', sizeMode: 'fixed', fixedSize: 12 },
    },
  }),
  from: 1,
  to: WALL_WORD.length,
  step: 1,
  camera: FACING_FRONT_WALL,
});

const stackingLip = fadeTip({
  id: 'stackingLip',
  color: CLOUD,
  states: [
    { ...BIN, base: { stackingLip: false } },
    { ...BIN, base: { stackingLip: true } },
  ],
  camera: { ...CLIP_CAMERA, el: 30 },
  part: { x: [0.35, 1], y: [0, 0.65], z: [0.45, 1] },
});

const screwHoles = fadeTip({
  id: 'screwHoles',
  color: CLOUD,
  states: [
    { ...BIN, base: { style: 'magnet' } },
    { ...BIN, base: { style: 'magnet_and_screw' } },
  ],
  camera: FROM_BELOW,
  part: { x: [0.5, 1], y: [0, 0.5], z: [0, 0.3] },
});

const magnetCrushRibs = fadeTip({
  id: 'magnetCrushRibs',
  color: CLOUD,
  states: [
    { ...BIN, base: { style: 'magnet' } },
    { ...BIN, base: { style: 'magnet', magnetCrushRibs: true } },
  ],
  camera: FROM_BELOW,
  part: { x: [0.82, 1], y: [0, 0.18], z: [0, 0.1] },
});

const FLOOR_WORD = 'CABLES';

const floorText = sweepTip({
  id: 'floorText',
  color: CLOUD,
  zoned: true,
  base: { ...SHALLOW_BIN, featureColors: WALL_TEXT_COLORS },
  at: (letters) => ({
    ...SHALLOW_BIN,
    featureColors: WALL_TEXT_COLORS,
    surfaceText: {
      floorText: FLOOR_WORD.slice(0, letters),
      floorStyle: { mode: 'emboss', anchor: 'center', sizeMode: 'fixed', fixedSize: 16 },
    },
  }),
  from: 1,
  to: FLOOR_WORD.length,
  step: 1,
  camera: { ...CLIP_CAMERA, az: -90, el: 62 },
});

const LIDDED = { ...SHALLOW_BIN, lid: { enabled: true, attachment: 'friction' } };
const LID_WORD = 'SPARES';

const lidText = sweepTip({
  id: 'lidText',
  color: CLOUD,
  zoned: true,
  base: { ...LIDDED, featureColors: WALL_TEXT_COLORS },
  at: (letters) => ({
    ...LIDDED,
    featureColors: WALL_TEXT_COLORS,
    surfaceText: {
      lidText: LID_WORD.slice(0, letters),
      lidStyle: { mode: 'emboss', anchor: 'center', sizeMode: 'fixed', fixedSize: 16 },
    },
  }),
  from: 1,
  to: LID_WORD.length,
  step: 1,
  camera: { ...CLIP_CAMERA, az: -90, el: 50 },
  lid: 0,
});

// A grid line runs across the middle of each wall, where the notch sits.
const lipNotches = fadeTip({
  id: 'lipNotches',
  color: CLOUD,
  states: [
    { ...BIN, base: { lipNotches: false } },
    { ...BIN, base: { lipNotches: true } },
  ],
  camera: { ...CLIP_CAMERA, az: -110, el: 45 },
  part: { x: [0.3, 1], y: [0.55, 1], z: [0.55, 1] },
});

// The default rail sits 21 mm below the rim, deeper than a 4-unit wall.
const TALL_BIN = { ...BIN, height: 6 };

const slideTray = fadeTip({
  id: 'slideTray',
  color: CLOUD,
  states: [TALL_BIN, { ...TALL_BIN, slide: { enabled: true } }],
});

interface ExamplesModule {
  KNIFE_BLOCK_EXAMPLES: readonly { params: ParamOverrides }[];
}

/** The gallery's knife block, which the slot shapes make too long to write out here. */
const knifeRest: Tip = {
  id: 'knifeRest',
  color: CLOUD,
  async capture(context) {
    const block = await context.stage.page.evaluate(async () => {
      const { KNIFE_BLOCK_EXAMPLES } = (await import(
        '/src/features/bin-designer/data/examples/knifeBlock.ts' satisfies string
      )) as ExamplesModule;
      const first = KNIFE_BLOCK_EXAMPLES.at(0);
      if (!first) throw new Error('no knife block example');
      return first.params;
    });
    return fadeTip({
      id: 'knifeRest',
      color: CLOUD,
      states: [{ ...block, knifeRest: { enabled: false } }, block],
      camera: { ...CLIP_CAMERA, az: -35, el: 40 },
      part: { x: [0.4, 1], y: [0, 1], z: [0, 1] },
    }).capture(context);
  },
};

const LABELLED = { ...BIN, compartments: COMPARTMENTS, label: { enabled: true } };

const multiColor = fadeTip({
  id: 'multiColor',
  color: CLOUD,
  zoned: true,
  states: [
    { ...LABELLED, featureColors: zones(CLOUD) },
    { ...LABELLED, featureColors: zones(CLOUD, { lip: '#fbbf24' }) },
    { ...LABELLED, featureColors: zones(CLOUD, { lip: '#fbbf24', labelTab: '#f87171' }) },
  ],
});

const AMBER = '#fbbf24';
// The preview's key light comes from behind and left of the bin. Parts with
// no glow of their own (label plates, detachable feet) read near-black on the
// dark card from the front, so their clips look from the lit side.
const FACING_BACK_WALL: Camera = { ...FACING_FRONT_WALL, az: FACING_FRONT_WALL.az + 180 };

interface PlateDrop {
  id: FeatureTipId;
  /** The tint paints the bin; the plates keep the label and text zones. */
  params: ParamOverrides;
  /** How far above its seat each plate starts before it drops in, in mm. */
  drop: number;
  camera?: Camera;
}

function plateDropTip({ id, params, drop, camera = CLIP_CAMERA }: PlateDrop): Tip {
  return {
    id,
    color: CLOUD,
    async capture({ stage }) {
      stage.setTint(this.color);
      await stage.setParams(params);
      stage.setPlateLift(drop);
      try {
        const view = await stage.fit(camera, await stage.bounds());
        const fall = ramp(30, drop, 0).map((plates) => ({ params, plates }));
        return await sweepLoop(stage, view, { params, plates: drop }, fall, { params, plates: 0 });
      } finally {
        stage.setPlateLift(null);
      }
    },
  };
}

const labelPlates = plateDropTip({
  id: 'labelPlates',
  params: {
    ...BIN,
    compartments: { ...COMPARTMENTS, compartmentTexts: ['M3', 'M4'] },
    // 14 mm is MIN_LABEL_SOCKET_TAB_DEPTH_MM: a shallower shelf builds no socket.
    label: { enabled: true, mode: 'socket', depth: 14 },
    featureColors: zones(CLOUD, { labelTab: AMBER, text: '#334155' }),
  },
  drop: 18,
});

const labelSlots = plateDropTip({
  id: 'labelSlots',
  params: {
    ...TOTE,
    wallLabelSlots: {
      enabled: true,
      sides: { front: false, back: true, left: false, right: false },
      everyCells: 1,
    },
    featureColors: zones(CLOUD, { labelTab: AMBER }),
  },
  drop: 34,
  camera: FACING_BACK_WALL,
});

const halfSockets = fadeTip({
  id: 'halfSockets',
  color: CLOUD,
  states: [SHALLOW_BIN, { ...SHALLOW_BIN, base: { halfSockets: true } }],
  camera: FROM_BELOW,
});

const interiorFillet = sweepTip({
  id: 'interiorFillet',
  color: CLOUD,
  base: { ...BIN, compartments: COMPARTMENTS },
  at: (interiorFilletMm) => ({ ...BIN, compartments: COMPARTMENTS, interiorFilletMm }),
  from: 1,
  to: 12,
  step: 0.5,
});

// The panel's flare widens the rim and keeps the base, so the stored overhang
// is the flare itself and the taper insets the base back by the same amount.
const taperWalls = sweepTip({
  id: 'taperWalls',
  color: CLOUD,
  base: BIN,
  at: (mm) => ({
    ...BIN,
    overhang: {
      enabled: true,
      left: mm,
      right: mm,
      front: mm,
      back: mm,
      taper: {
        enabled: true,
        profile: 'chamfer',
        bandHeight: 21,
        left: mm,
        right: mm,
        front: mm,
        back: mm,
      },
    },
  }),
  from: 1,
  to: 10,
  step: 0.5,
  camera: { ...FACING_BACK_WALL, el: 12 },
});

/** How far the feet drop off the bin, in mm. */
const FEET_DROP = 24;
const DETACHABLE = {
  ...BIN,
  base: { feet: 'detachable' },
  // The base zone paints the separate feet part, so it stands apart from the bin.
  featureColors: zones(CLOUD, { base: AMBER }),
};

const detachableFeet: Tip = {
  id: 'detachableFeet',
  color: CLOUD,
  async capture({ stage }) {
    stage.setTint(null);
    await stage.setParams(DETACHABLE);
    const camera: Camera = { ...CLIP_CAMERA, az: CLIP_CAMERA.az + 180, el: -24 };
    await stage.setLidOffset(0);
    const attached = await stage.bounds();
    await stage.setLidOffset(FEET_DROP);
    const dropped = await stage.bounds();
    const view = await stage.fit(camera, { points: [...attached.points, ...dropped.points] });
    const fall = ramp(30, 0, FEET_DROP).map((lid) => ({ params: DETACHABLE, lid }));
    return sweepLoop(stage, view, { params: DETACHABLE, lid: 0 }, fall, {
      params: DETACHABLE,
      lid: FEET_DROP,
    });
  },
};

/** How far each lid type opens: mm for capping and sliding lids; a hinged lid swings to its stop. */
// From above, a lift reads shorter than a slide, hence the longer lift.
const LID_OPEN: Partial<Record<LidAttachment, number>> = { friction: 36, slide: 42 };

/**
 * Each lid type is framed on its own, so the bin stays large whichever way its
 * lid moves. Per type: a crossfade from the previous type's closed bin,
 * seen from the previous framing; an ease into this type's framing; then the
 * open, a hold, and the close.
 */
const lids: Tip = {
  id: 'lids',
  color: '#f87171',
  async capture({ stage }) {
    stage.setTint(this.color);
    const design = (attachment: LidAttachment): ParamOverrides => ({
      width: 2,
      depth: 2,
      height: 4,
      lid: { enabled: true, attachment },
    });
    const FADE = 12;
    const EASE = 12;
    const OPEN = 16;
    const HOLD_OPEN = 6;
    const CLOSE = LID_TIP_SEGMENT_SECONDS * FPS - FADE - EASE - OPEN - HOLD_OPEN;

    const views: View[] = [];
    const opens: number[] = [];
    for (const attachment of LID_TIP_SEGMENTS) {
      await stage.setParams(design(attachment));
      const open = Math.min(LID_OPEN[attachment] ?? Infinity, await stage.lidOffsetMax());
      opens.push(open);
      await stage.setLidOffset(0);
      const closed: Bounds = await stage.bounds();
      await stage.setLidOffset(open);
      const opened = await stage.bounds();
      views.push(await stage.fit(CLIP_CAMERA, { points: [...closed.points, ...opened.points] }));
    }

    const n = LID_TIP_SEGMENTS.length;
    const segments: ThemeFrames[][] = [];
    const closedOwn: ThemeFrames[] = [];
    const closedFromPrev: ThemeFrames[] = [];
    for (const [s, attachment] of LID_TIP_SEGMENTS.entries()) {
      const view = views.at(s);
      const prevView = views.at((s + n - 1) % n);
      const open = opens.at(s);
      if (!view || !prevView || open === undefined) throw new Error('missing lid framing');
      await stage.setParams(design(attachment));
      await stage.setLidOffset(0);
      closedFromPrev.push(await stage.render(prevView));
      closedOwn.push(await stage.render(view));
      const eased: ThemeFrames[] = [];
      for (let k = 1; k <= EASE; k++) {
        eased.push(await stage.render(lerpView(prevView, view, easeInOut(k / EASE))));
      }
      const motion = await renderRun(
        stage,
        view,
        [...ramp(OPEN, 0, open), ...hold(HOLD_OPEN, open), ...ramp(CLOSE, open, 0)].map((lid) => ({
          params: design(attachment),
          lid,
        }))
      );
      segments.push([...eased, ...motion]);
    }

    const frames: ThemeFrames[] = [];
    for (let s = 0; s < n; s++) {
      const from = closedOwn.at((s + n - 1) % n);
      const to = closedFromPrev.at(s);
      if (!from || !to) throw new Error('missing closed lid frame');
      for (let i = 0; i < FADE; i++) frames.push(await stage.blend(from, to, easeInOut(i / FADE)));
      frames.push(...(segments[s] ?? []));
    }
    // The hinged lid standing open is the most telling single frame.
    const hinged = LID_TIP_SEGMENTS.indexOf('hinge');
    const poster =
      Math.max(0, hinged) * LID_TIP_SEGMENT_SECONDS * FPS + FADE + EASE + OPEN + HOLD_OPEN / 2;
    return { frames, poster };
  },
};

// A pocket cuts nothing unless both flags make the body solid, and its colour
// paints only on a bin with colour zones.
const SOLID_BIN: ParamOverrides = {
  ...BIN,
  style: 'solid',
  base: { solid: true },
  featureColors: zones(CLOUD),
};
const POCKET_CLOSE_UP: Part = { x: [0.12, 0.88], y: [0.12, 0.88], z: [0, 1] };

function pocketed(pocket: Record<string, unknown>): ParamOverrides {
  return {
    ...SOLID_BIN,
    cutouts: [
      {
        id: 'pocket',
        shape: 'rectangle',
        x: 16,
        y: 22,
        width: 51,
        depth: 39,
        cutDepth: 4,
        rotation: 0,
        cornerRadius: 5,
        label: '',
        groupId: null,
        color: AMBER,
        ...pocket,
      },
    ],
  };
}

const cutoutDepth = fadeTip({
  id: 'cutoutDepth',
  color: CLOUD,
  zoned: true,
  part: POCKET_CLOSE_UP,
  states: [pocketed({}), pocketed({ depthMode: 'floor' }), pocketed({ depthMode: 'through' })],
});

const cutoutLean = sweepTip({
  id: 'cutoutLean',
  color: CLOUD,
  zoned: true,
  part: POCKET_CLOSE_UP,
  // Shallow enough that the low edge at 30° stays in the fill, clear of the feet.
  base: pocketed({ cutDepth: 12 }),
  at: (leanDeg) => pocketed({ cutDepth: 12, leanDeg }),
  from: 0,
  to: 30,
  step: 1,
});

const cutoutEntryEdge = fadeTip({
  id: 'cutoutEntryEdge',
  color: CLOUD,
  zoned: true,
  part: POCKET_CLOSE_UP,
  states: [
    pocketed({ cutDepth: 14 }),
    pocketed({ cutDepth: 14, chamferWidth: 4 }),
    pocketed({ cutDepth: 14, chamferWidth: 4, entryProfile: 'round' }),
  ],
});

const CAN_TROUGH = { x: 0, y: 28.5, width: 83, depth: 26, cutDepth: 13 };

const cutoutCradle = fadeTip({
  id: 'cutoutCradle',
  color: CLOUD,
  zoned: true,
  states: [pocketed(CAN_TROUGH), pocketed({ ...CAN_TROUGH, cradle: true })],
});

export const TIPS_3D: readonly Tip[] = [
  scoops,
  lids,
  handles,
  wallCutouts,
  lowFront,
  labelTabs,
  overhang,
  slant,
  pullTab,
  wallPattern,
  drainageHoles,
  floorTexture,
  wallTexture,
  lidTexture,
  labelPlates,
  magnetHoles,
  multiColor,
  wallText,
  lightweightFloor,
  labelSlots,
  detachableFeet,
  halfSockets,
  interiorFillet,
  taperWalls,
  stackingLip,
  screwHoles,
  magnetCrushRibs,
  floorText,
  lidText,
  lipNotches,
  slideTray,
  knifeRest,
  cutoutDepth,
  cutoutLean,
  cutoutEntryEdge,
  cutoutCradle,
];
