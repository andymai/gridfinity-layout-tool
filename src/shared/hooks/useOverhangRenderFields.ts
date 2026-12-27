import { useMemo } from 'react';
import type { Bin } from '@/core/types';
import type { BoxOverhang } from '@/shared/hooks/useBinGeometry';
import { overhangRenderFields } from '@/shared/utils/overhangRender';
import { useLinkedDesignKinds } from './useLinkedDesignKinds';
import { useLinkedDesignOverhangs } from './useLinkedDesignOverhangs';
import { useSlantLayout } from './useSlantLayout';

/** `overhangRenderFields` on the open layout and the saved designs, the same function while neither changes. */
export function useOverhangRenderFields(): (bin: Bin) => { overhang?: BoxOverhang } {
  const layout = useSlantLayout();
  const kinds = useLinkedDesignKinds();
  const overhangs = useLinkedDesignOverhangs();
  return useMemo(
    () => (bin) => {
      const id = bin.linkedDesignId;
      const design = id && { kind: kinds.get(id), overhangMm: overhangs.get(id) };
      return overhangRenderFields(bin, layout, design || undefined);
    },
    [layout, kinds, overhangs]
  );
}
