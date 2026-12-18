import { useMemo } from 'react';
import type { Cutout } from '@/features/bin-designer/types';
import { useDesignerStore } from '@/features/bin-designer/store';
import { cutoutDepthFrame } from '@/shared/utils/cutoutDepth';
import { planNestedOpenings } from '@/shared/utils/nestedCutoutOpenings';
import type { CutSizeLines } from '../panel/CutoutsSection/cutoutSectionVisibility';
import { cutSizeText } from '../panel/CutoutsSection/cutoutSectionVisibility';

/**
 * The Fit section's cut size for `live`, the cutout as the fields show it.
 * The nesting plan reads the committed cutouts: a drag previews one pocket,
 * and planning every pocket on each pointer move would stall it.
 */
export function useCutSize(live: Cutout): CutSizeLines | null {
  const params = useDesignerStore((s) => s.params);
  const nested = useMemo(
    () => planNestedOpenings(params.cutouts, cutoutDepthFrame(params).fillDepthMm),
    [params]
  );
  const cutouts = params.cutouts.map((c) => (c.id === live.id ? live : c));
  return cutSizeText(live, { ...params, cutouts }, nested);
}
