import type { BaseplateTipId } from '../../src/features/baseplate/data/featureTips';
import { CLIP_CAMERA } from './stage';
import type { BaseplateOverrides, BaseplateStage, Camera, ThemeFrames } from './stage';
import { CLOUD, crossfade, partOf } from './tips3d';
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

const SCREWS = { enabled: true, diameter: 3.4, headStyle: 'countersink', headDiameter: 6 };
const MOUNT_MAGNETS = { enabled: true, diameter: 6.5, depth: 2 };

export const TIPS_BASEPLATE: readonly BaseplateTip[] = [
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
