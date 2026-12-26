import type { BinDesignMaker } from '@/features/ask-ai/adapter';
import { defaultsForNewDesign } from '@/features/bin-designer/store/helpers';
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
    };
  },
  create: createBinDesigns,
};
