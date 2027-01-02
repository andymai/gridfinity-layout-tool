import {
  FOOT_WALL_MAX_MM,
  FOOT_WALL_MIN_MM,
  FOOT_WALL_STEP_MM,
} from '@/features/bin-designer/types/base';

/** Each text holds from its wall, in mm, up to the next one. */
const DESCRIPTIONS = [
  { from: 0.4, key: 'binDesigner.footWallThickness.minimal' },
  { from: 0.6, key: 'binDesigner.footWallThickness.thin' },
  { from: 1.2, key: 'binDesigner.footWallThickness.medium' },
  { from: 2, key: 'binDesigner.footWallThickness.standard' },
  { from: 2.4, key: 'binDesigner.footWallThickness.strong' },
] as const;

const STOP_COUNT = Math.round((FOOT_WALL_MAX_MM - FOOT_WALL_MIN_MM) / FOOT_WALL_STEP_MM) + 1;

/** The stops of the foot wall slider, each with the key of its description. */
export const FOOT_WALL_STOPS = Array.from({ length: STOP_COUNT }, (_, i) => {
  // Without the rounding, float drift stores walls such as 0.6000000000000001.
  const value = Number((FOOT_WALL_MIN_MM + i * FOOT_WALL_STEP_MM).toFixed(1));
  const { key } = DESCRIPTIONS.findLast(({ from }) => value >= from) ?? DESCRIPTIONS[0];
  return { value, key };
});
