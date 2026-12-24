import { useDeferredValue, useMemo } from 'react';
import type { Cutout } from '@/features/bin-designer/types';
import { useDesignerStore } from '@/features/bin-designer/store';
import { buildableCutouts } from '@/shared/utils/cutoutCutPlan';
import { cutoutDepthFrame } from '@/shared/utils/cutoutDepth';
import { planNestedOpenings } from '@/shared/utils/nestedCutoutOpenings';
import type { CutSizeLines } from '../panel/CutoutsSection/cutoutSectionVisibility';
import { cutSizeText } from '../panel/CutoutsSection/cutoutSectionVisibility';

/**
 * The Fit section's cut size for `cutout` with its drag preview `patch`, as
 * the fields show it.
 */
export function useCutSize(
  cutout: Cutout,
  patch: Partial<Cutout> | undefined
): CutSizeLines | null {
  const params = useDesignerStore((s) => s.params);
  const live = useMemo(() => ({ ...cutout, ...patch }), [cutout, patch]);
  const host = useMemo(
    () => ({ ...params, cutouts: params.cutouts.map((c) => (c.id === live.id ? live : c)) }),
    [params, live]
  );
  // The plan checks each pocket against every other. Deferred, a drag keeps
  // its frame rate while the plan catches up with the moved pocket.
  const planned = useDeferredValue(host);
  const nested = useMemo(
    () => planNestedOpenings(buildableCutouts(planned), cutoutDepthFrame(planned).fillDepthMm),
    [planned]
  );
  return cutSizeText(live, host, nested);
}
