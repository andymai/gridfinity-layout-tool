/**
 * Clips for the layout editor's play dots, written by
 * `pnpm run capture:feature-tips layout:<id>`; `layoutTips.test.ts` fails if
 * one is missing.
 */

import layersDark from './clips/layers.dark.mp4';
import layersDarkPoster from './clips/layers.dark.webp';
import layersLight from './clips/layers.light.mp4';
import layersLightPoster from './clips/layers.light.webp';
import categoriesDark from './clips/categories.dark.mp4';
import categoriesDarkPoster from './clips/categories.dark.webp';
import categoriesLight from './clips/categories.light.mp4';
import categoriesLightPoster from './clips/categories.light.webp';
import binListDark from './clips/binList.dark.mp4';
import binListDarkPoster from './clips/binList.dark.webp';
import binListLight from './clips/binList.light.mp4';
import binListLightPoster from './clips/binList.light.webp';
import type { FeatureTipEntry } from '@/shared/components/FeatureTip/types';

export type LayoutTipId = 'layers' | 'categories' | 'binList';

export const LAYOUT_TIPS: Readonly<Record<LayoutTipId, FeatureTipEntry>> = {
  layers: {
    captionKey: 'layoutTip.layers',
    clips: {
      light: { video: layersLight, poster: layersLightPoster },
      dark: { video: layersDark, poster: layersDarkPoster },
    },
  },
  categories: {
    captionKey: 'layoutTip.categories',
    clips: {
      light: { video: categoriesLight, poster: categoriesLightPoster },
      dark: { video: categoriesDark, poster: categoriesDarkPoster },
    },
  },
  binList: {
    captionKey: 'layoutTip.binList',
    clips: {
      light: { video: binListLight, poster: binListLightPoster },
      dark: { video: binListDark, poster: binListDarkPoster },
    },
  },
};
