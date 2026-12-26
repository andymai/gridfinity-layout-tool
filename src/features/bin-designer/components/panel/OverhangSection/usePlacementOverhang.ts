/**
 * The overhang the layout bin this design was opened from prints with, when it
 * is not the design's own.
 *
 * Export replaces a design's `params.overhang` with the placement's resolved
 * overhang. The drawer margin is written into the design too, so the two differ
 * for an expanded bin, for an edit made here, and until that write lands.
 */

import { useMemo } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useLayoutStore } from '@/core/store/layout';
import type { OverhangConfig } from '@/core/types';
import { useDesignerStore } from '@/features/bin-designer/store';
import { useDesignerRouting } from '@/shared/hooks/useDesignerRouting';
import { bodyOverhang } from '@/shared/utils/bodyShape';
import { explicitBinOverhang, resolveBinOverhang } from '@/shared/utils/drawerMargin';
import type { ResolvedOverhang } from '@/shared/utils/overhang';
import { overhangInDesign } from '@/shared/utils/placementTurn';
import { sameJson } from '@/shared/utils/stableJson';
import type { OverhangSide } from './useOverhangSection';

export interface PlacementOverhang {
  readonly source: 'margin' | 'expandToFit';
  /** Only the sides the placement actually extends, in panel order. */
  readonly sides: readonly { readonly side: OverhangSide; readonly mm: number }[];
}

const SIDE_ORDER: readonly OverhangSide[] = ['left', 'right', 'front', 'back'];

export function usePlacementOverhang(): PlacementOverhang | null {
  const { placementBinIdFromUrl } = useDesignerRouting();
  const { currentDesignId, own, cellMask, width, depth } = useDesignerStore(
    useShallow((s) => ({
      currentDesignId: s.currentDesignId,
      own: s.params.overhang,
      cellMask: s.params.cellMask,
      width: s.params.width,
      depth: s.params.depth,
    }))
  );
  const { bins, drawer, baseplateParams, heightUnitMm, lowProfileBase } = useLayoutStore(
    useShallow((s) => ({
      bins: s.layout.bins,
      drawer: s.layout.drawer,
      baseplateParams: s.layout.baseplateParams,
      heightUnitMm: s.layout.heightUnitMm,
      lowProfileBase: s.layout.lowProfileBase,
    }))
  );

  return useMemo(() => {
    if (placementBinIdFromUrl === null || currentDesignId === null) return null;
    const bin = bins.find((b) => b.id === placementBinIdFromUrl);
    if (bin?.linkedDesignId !== currentDesignId) return null;
    // No linked kind: this section only renders for a parametric bin, which
    // always extends, and the export resolves those without one too.
    const overhang = resolveBinOverhang(bin, {
      drawer,
      baseplateParams,
      heightUnitMm,
      lowProfileBase,
    });
    if (!overhang) return null;
    const inDesign = overhangInDesign(overhang, bin, { width, depth });
    const printed = (of: OverhangConfig | undefined): ResolvedOverhang =>
      bodyOverhang({ overhang: of, cellMask });
    if (sameJson(printed(inDesign), printed(own))) return null;
    const sides = SIDE_ORDER.map((side) => ({ side, mm: Math.max(0, overhang[side]) })).filter(
      (s) => s.mm > 0
    );
    if (sides.length === 0) return null;
    return { source: explicitBinOverhang(bin) ? 'expandToFit' : 'margin', sides };
  }, [
    placementBinIdFromUrl,
    currentDesignId,
    own,
    cellMask,
    width,
    depth,
    bins,
    drawer,
    baseplateParams,
    heightUnitMm,
    lowProfileBase,
  ]);
}
