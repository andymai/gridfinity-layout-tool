import type { BinDesignMaker } from '@/features/ask-ai/adapter';
import { defaultsForNewDesign } from '@/features/bin-designer/store/helpers';
import { stableJson } from '@/shared/utils/stableJson';
import { createBinDesigns } from './createBinDesigns';
import { planBinDesigns } from './planBinDesigns';

export const binDesignMaker: BinDesignMaker = {
  plan: (layout) => {
    const { groups, left } = planBinDesigns(layout, defaultsForNewDesign());
    return {
      designs: groups.map(({ params: { width, depth, height }, bins }) => ({
        width,
        depth,
        height,
        bins: bins.length,
      })),
      left,
      key: stableJson(groups.map(({ key, bins }) => [key, bins.map(({ id }) => id)])),
    };
  },
  create: createBinDesigns,
};
