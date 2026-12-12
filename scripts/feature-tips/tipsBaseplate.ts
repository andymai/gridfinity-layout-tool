import type { BaseplateTipId } from '../../src/features/baseplate/data/featureTips';
import {
  CONNECTOR_TIP_SEGMENT_SECONDS,
  CONNECTOR_TIP_SEGMENTS,
} from '../../src/features/baseplate/data/featureTips/timing';
import { FPS } from './encode';
import { CLIP_CAMERA } from './stage';
import type { BaseplateOverrides, BaseplateStage, Camera, ThemeFrames } from './stage';
import { CLOUD, crossfade, easeInOut, partOf } from './tips3d';
import type { Clip, Part } from './tips3d';

export interface BaseplateTip {
  id: BaseplateTipId;
  capture(stage: BaseplateStage): Promise<Clip>;
}

const PLATE = { baseplateWidth: 3, baseplateDepth: 2 };
const FROM_BELOW: Camera = { ...CLIP_CAMERA, el: -60 };
const WHOLE_HEIGHT: Part['z'] = [0, 1];

function fadeTip(
  id: BaseplateTipId,
  states: readonly BaseplateOverrides[],
  { camera = CLIP_CAMERA, part }: { camera?: Camera; part?: Part } = {}
): BaseplateTip {
  return {
    id,
    async capture(stage) {
      const plates = states.map((s) => ({ ...PLATE, ...s }));
      const last = plates.at(-1);
      if (!last || plates.length < 2) throw new Error(`${id} needs two states`);
      stage.setTint(CLOUD);
      await stage.setParams(last);
      const whole = await stage.bounds();
      const view = await stage.fit(camera, part ? partOf(whole, part) : whole);
      const shots: ThemeFrames[] = [];
      for (const plate of plates) {
        await stage.setParams(plate);
        shots.push(await stage.render(view));
      }
      return crossfade((a, b, t) => stage.blend(a, b, t), shots, id);
    },
  };
}

const SPLIT_PLATE = {
  baseplateWidth: 4,
  baseplateDepth: 2,
  splitOverride: { cols: [2, 2], rows: [2] },
  connectorNubs: true,
};
const JOINT: Camera = { ...CLIP_CAMERA, az: -20, el: 45 };
const JOINT_PART: Part = { x: [0.47, 0.53], y: [0.44, 0.56], z: WHOLE_HEIGHT };
const FADE = 12;

/**
 * One state per chip: each segment opens on the fade in from the state
 * before, so a chip changes on the same frame as its fade starts.
 */
const connectors: BaseplateTip = {
  id: 'connectors',
  async capture(stage) {
    stage.setTint(CLOUD);
    const plates = CONNECTOR_TIP_SEGMENTS.map((connectorStyle) => ({
      ...SPLIT_PLATE,
      connectorStyle,
    }));
    await stage.setParams(plates[0], 'exploded');
    const view = await stage.fit(JOINT, partOf(await stage.bounds(), JOINT_PART));
    const shots: ThemeFrames[] = [];
    for (const plate of plates) {
      await stage.setParams(plate, 'exploded');
      shots.push(await stage.render(view));
    }
    const per = CONNECTOR_TIP_SEGMENT_SECONDS * FPS;
    const frames: ThemeFrames[] = [];
    for (const [i, shot] of shots.entries()) {
      const prev = shots.at(i - 1) ?? shot;
      for (let k = 0; k < FADE; k++)
        frames.push(await stage.blend(prev, shot, easeInOut(k / FADE)));
      for (let k = FADE; k < per; k++) frames.push(shot);
    }
    return { frames, poster: FADE + Math.floor((per - FADE) / 2) };
  },
};

const STACK = {
  baseplateWidth: 2,
  baseplateDepth: 2,
  stackPrint: { enabled: true, gapMm: 0.2, copies: 3 },
};
const SEPARATE_MM = 40;

const stackPrint: BaseplateTip = {
  id: 'stackPrint',
  async capture(stage) {
    stage.setTint(CLOUD);
    await stage.setParams(STACK);
    await stage.setStackSeparation(0);
    const closed = await stage.bounds();
    await stage.setStackSeparation(SEPARATE_MM);
    const opened = await stage.bounds();
    const view = await stage.fit(
      { ...CLIP_CAMERA, el: 25 },
      { points: [...closed.points, ...opened.points] }
    );
    const at = async (mm: number): Promise<ThemeFrames> => {
      await stage.setStackSeparation(mm);
      return stage.render(view);
    };
    const frames: ThemeFrames[] = [];
    const shut = await at(0);
    for (let k = 0; k < 18; k++) frames.push(shut);
    for (let k = 1; k <= 30; k++) frames.push(await at(SEPARATE_MM * easeInOut(k / 30)));
    const open = frames.at(-1) ?? shut;
    const poster = frames.length + 12;
    for (let k = 0; k < 24; k++) frames.push(open);
    for (let k = 1; k < 30; k++) frames.push(await at(SEPARATE_MM * (1 - easeInOut(k / 30))));
    return { frames, poster };
  },
};

const SCREWS = { enabled: true, diameter: 3.4, headStyle: 'countersink', headDiameter: 6 };
const MOUNT_MAGNETS = { enabled: true, diameter: 6.5, depth: 2 };

export const TIPS_BASEPLATE: readonly BaseplateTip[] = [
  connectors,
  stackPrint,
  fadeTip('ecoPlate', [{}, { ecoPlate: true }]),
  fadeTip('magnetHoles', [{}, { magnetHoles: true }]),
  fadeTip('solidFloor', [{}, { solidFloor: true }]),
  fadeTip('screwHoles', [{}, { screwHoles: SCREWS }]),
  fadeTip(
    'magnetPopOutHoles',
    [{ magnetHoles: true }, { magnetHoles: true, magnetPopOutHoles: true }],
    {
      camera: FROM_BELOW,
      part: { x: [0.33, 0.67], y: [0, 0.36], z: WHOLE_HEIGHT },
    }
  ),
  fadeTip('mountMagnets', [{}, { mountMagnets: MOUNT_MAGNETS }], {
    camera: FROM_BELOW,
    part: { x: [0.21, 0.46], y: [0.33, 0.67], z: WHOLE_HEIGHT },
  }),
];
