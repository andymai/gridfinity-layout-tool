import { useCallback } from 'react';
import { useShallow } from 'zustand/react/shallow';
import type { BedCapacity } from '@/core/constants';
import { useLayoutStore } from '@/core/store/layout';
import { effectiveGridUnitMmY, type DesignId } from '@/core/types';
import type { OverhangSource } from '@/shared/utils/drawerMargin';
import { binBedFit, placedBinBedCapacity } from '@/shared/utils/binSplitFit';
import { placedBinSplitGrid, placedBinSplitPieces } from '@/shared/utils/splitFootCells';
import { useSettingsStore } from '@/core/store';
import { useBinOverhang } from './useBinOverhangSpan';
import { useLinkedDesignsKeptWhole } from './useLinkedDesignsKeptWhole';
import { useLinkedDesignSplitGrids } from './useLinkedDesignSplitGrids';

type PlacedBin = OverhangSource & {
  readonly linkedDesignId?: DesignId;
  readonly halfTurned?: boolean;
};

/**
 * The layout's print bed fitted to one placed bin, as the print list and the
 * layout ZIP cut it: either way round, its overhang charged, and its linked
 * design's split switch applied. A bin that is cut also carries its pieces, cut
 * along grid lines when its design does.
 */
export function useBinBedCapacity(): (bin: PlacedBin) => BedCapacity {
  const { printBedSize, printBedDepth, gridUnitMm, gridUnitMmY, drawer } = useLayoutStore(
    useShallow((state) => ({
      drawer: state.layout.drawer,
      printBedSize: state.layout.printBedSize,
      printBedDepth: state.layout.printBedDepth,
      gridUnitMm: state.layout.gridUnitMm,
      gridUnitMmY: effectiveGridUnitMmY(state.layout),
    }))
  );
  const overhangFor = useBinOverhang();
  const keptWhole = useLinkedDesignsKeptWhole();
  const splitGrids = useLinkedDesignSplitGrids();
  const appSplitMode = useSettingsStore((s) => s.settings.splitMode);
  return useCallback(
    (bin) => {
      const overhang = overhangFor(bin);
      const capacity = placedBinBedCapacity(
        {
          width: bin.width,
          depth: bin.depth,
          gridUnitMm,
          gridUnitMmY,
          overhang,
          splitToFitBed: !(bin.linkedDesignId !== undefined && keptWhole.has(bin.linkedDesignId)),
        },
        printBedSize,
        printBedDepth
      );
      if (bin.width <= capacity.width && bin.depth <= capacity.depth) return capacity;
      return {
        ...capacity,
        pieces: placedBinSplitPieces(
          bin,
          capacity,
          placedBinSplitGrid(bin, splitGrids, drawer),
          { gridUnitMm, gridUnitMmY },
          appSplitMode,
          (size) => binBedFit({ ...size, overhang }, printBedSize, printBedDepth).chunk
        ),
      };
    },
    [
      printBedSize,
      printBedDepth,
      gridUnitMm,
      gridUnitMmY,
      drawer,
      overhangFor,
      keptWhole,
      splitGrids,
      appSplitMode,
    ]
  );
}
