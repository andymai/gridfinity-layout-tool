/**
 * Clips for the baseplate generator's play dots, written by
 * `pnpm run capture:feature-tips baseplate:<id>`; `featureTips.test.ts` fails
 * if one is missing.
 */

import ecoPlateDark from './clips/ecoPlate.dark.mp4';
import ecoPlateDarkPoster from './clips/ecoPlate.dark.webp';
import ecoPlateLight from './clips/ecoPlate.light.mp4';
import ecoPlateLightPoster from './clips/ecoPlate.light.webp';
import magnetHolesDark from './clips/magnetHoles.dark.mp4';
import magnetHolesDarkPoster from './clips/magnetHoles.dark.webp';
import magnetHolesLight from './clips/magnetHoles.light.mp4';
import magnetHolesLightPoster from './clips/magnetHoles.light.webp';
import magnetPopOutHolesDark from './clips/magnetPopOutHoles.dark.mp4';
import magnetPopOutHolesDarkPoster from './clips/magnetPopOutHoles.dark.webp';
import magnetPopOutHolesLight from './clips/magnetPopOutHoles.light.mp4';
import magnetPopOutHolesLightPoster from './clips/magnetPopOutHoles.light.webp';
import mountMagnetsDark from './clips/mountMagnets.dark.mp4';
import mountMagnetsDarkPoster from './clips/mountMagnets.dark.webp';
import mountMagnetsLight from './clips/mountMagnets.light.mp4';
import mountMagnetsLightPoster from './clips/mountMagnets.light.webp';
import screwHolesDark from './clips/screwHoles.dark.mp4';
import screwHolesDarkPoster from './clips/screwHoles.dark.webp';
import screwHolesLight from './clips/screwHoles.light.mp4';
import screwHolesLightPoster from './clips/screwHoles.light.webp';
import solidFloorDark from './clips/solidFloor.dark.mp4';
import solidFloorDarkPoster from './clips/solidFloor.dark.webp';
import solidFloorLight from './clips/solidFloor.light.mp4';
import solidFloorLightPoster from './clips/solidFloor.light.webp';
import type { FeatureTipEntry } from '@/shared/components/FeatureTip/types';

export type BaseplateTipId =
  | 'ecoPlate'
  | 'magnetHoles'
  | 'solidFloor'
  | 'screwHoles'
  | 'magnetPopOutHoles'
  | 'mountMagnets';

export const BASEPLATE_TIPS: Readonly<Record<BaseplateTipId, FeatureTipEntry>> = {
  ecoPlate: {
    captionKey: 'baseplate.ecoPlateDetail',
    clips: {
      light: { video: ecoPlateLight, poster: ecoPlateLightPoster },
      dark: { video: ecoPlateDark, poster: ecoPlateDarkPoster },
    },
  },
  magnetHoles: {
    captionKey: 'baseplate.featureTip.magnetHoles',
    clips: {
      light: { video: magnetHolesLight, poster: magnetHolesLightPoster },
      dark: { video: magnetHolesDark, poster: magnetHolesDarkPoster },
    },
  },
  solidFloor: {
    captionKey: 'baseplate.featureTip.solidFloor',
    clips: {
      light: { video: solidFloorLight, poster: solidFloorLightPoster },
      dark: { video: solidFloorDark, poster: solidFloorDarkPoster },
    },
  },
  screwHoles: {
    captionKey: 'baseplate.featureTip.screwHoles',
    clips: {
      light: { video: screwHolesLight, poster: screwHolesLightPoster },
      dark: { video: screwHolesDark, poster: screwHolesDarkPoster },
    },
  },
  magnetPopOutHoles: {
    captionKey: 'baseplate.magnetPopOutHolesDetail',
    clips: {
      light: { video: magnetPopOutHolesLight, poster: magnetPopOutHolesLightPoster },
      dark: { video: magnetPopOutHolesDark, poster: magnetPopOutHolesDarkPoster },
    },
  },
  mountMagnets: {
    captionKey: 'baseplate.featureTip.mountMagnets',
    clips: {
      light: { video: mountMagnetsLight, poster: mountMagnetsLightPoster },
      dark: { video: mountMagnetsDark, poster: mountMagnetsDarkPoster },
    },
  },
};
