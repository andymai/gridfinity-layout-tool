import { useCallback } from 'react';
import type { OverhangSpan } from '@/core/constants';
import type { Bin } from '@/core/types';
import type { OverhangConfig } from '@/shared/types/bin';
import { resolveBinOverhang } from '@/shared/utils/drawerMargin';
import { resolveOverhang } from '@/shared/utils/overhang';
import { leanOverhang, placedSlant } from '@/shared/utils/placedSlant';
import { useLinkedDesignKinds } from './useLinkedDesignKinds';
import { useLinkedDesignOverhangs } from './useLinkedDesignOverhangs';
import { useSlantLayout } from './useSlantLayout';

export interface BedReach {
  /** What a print bed charges past the footprint: the overhang, or the lean of a slanted bin. */
  readonly overhang: OverhangConfig | undefined;
  /** No export cuts a slanted bin. */
  readonly slanted: boolean;
}

/**
 * How a placed bin reaches past its footprint on the print bed. The overhang is
 * resolved the way the print list and layout ZIP resolve it: the placement's
 * overhang wins, and the linked design's is the fallback.
 */
export function useBinBedReach(): (bin: Bin) => BedReach {
  const slantLayout = useSlantLayout();
  const designKinds = useLinkedDesignKinds();
  const designOverhangs = useLinkedDesignOverhangs();
  return useCallback(
    (bin) => {
      // `placedSlant` reads the registry that `designOverhangs` follows.
      const slant = placedSlant(bin, slantLayout);
      if (slant) return { overhang: leanOverhang(slant), slanted: true };
      const linkedId = bin.linkedDesignId;
      const linkedKind = linkedId === undefined ? undefined : designKinds.get(linkedId);
      return {
        overhang:
          resolveBinOverhang(bin, slantLayout.drawer, slantLayout.baseplateParams, linkedKind) ??
          (linkedId === undefined ? undefined : designOverhangs.get(linkedId)),
        slanted: false,
      };
    },
    [slantLayout, designKinds, designOverhangs]
  );
}

/** How far a placed bin's body reaches past its footprint, per axis: {@link useBinBedReach}. */
export function useBinOverhangSpan(): (bin: Bin) => OverhangSpan {
  const reachFor = useBinBedReach();
  return useCallback(
    (bin) => {
      const o = resolveOverhang(reachFor(bin).overhang);
      return { width: o.left + o.right, depth: o.front + o.back };
    },
    [reachFor]
  );
}
