import { useCallback } from 'react';
import { useShallow } from 'zustand/react/shallow';
import type { BedCapacity } from '@/core/constants';
import { useLayoutStore } from '@/core/store/layout';
import { effectiveGridUnitMmY, type Bin } from '@/core/types';
import { binBedFit, placedBinBedCapacity } from '@/shared/utils/binSplitFit';
import { placedBinSplitGrid, placedBinSplitPieces } from '@/shared/utils/splitFootCells';
import { useSettingsStore } from '@/core/store';
import { useBinBedReach } from './useBinOverhangSpan';
import { useLinkedDesignsKeptWhole } from './useLinkedDesignsKeptWhole';
import { useLinkedDesignSplitGrids } from './useLinkedDesignSplitGrids';

/**
 * The layout's print bed fitted to one placed bin, as the print list and the
 * layout ZIP cut it: either way round, its overhang charged, and its linked
 * design's split switch applied. A slanted bin stays whole, with its lean
 * charged. A bin that is cut also carries its pieces, cut along grid lines when
 * its design does.
 */
export function useBinBedCapacity(): (bin: Bin) => BedCapacity {
  const { printBedSize, printBedDepth, gridUnitMm, gridUnitMmY, drawer } = useLayoutStore(
    useShallow((state) => ({
      drawer: state.layout.drawer,
      printBedSize: state.layout.printBedSize,
      printBedDepth: state.layout.printBedDepth,
      gridUnitMm: state.layout.gridUnitMm,
      gridUnitMmY: effectiveGridUnitMmY(state.layout),
    }))
  );
  const reachFor = useBinBedReach();
  const keptWhole = useLinkedDesignsKeptWhole();
  const splitGrids = useLinkedDesignSplitGrids();
  const appSplitMode = useSettingsStore((s) => s.settings.splitMode);
  return useCallback(
    (bin) => {
      const { overhang, slanted } = reachFor(bin);
      const designWhole = bin.linkedDesignId !== undefined && keptWhole.has(bin.linkedDesignId);
      const capacity = placedBinBedCapacity(
        {
          width: bin.width,
          depth: bin.depth,
          gridUnitMm,
          gridUnitMmY,
          overhang,
          splitToFitBed: !slanted && !designWhole,
        },
        printBedSize,
        printBedDepth
      );
      if (bin.width <= capacity.width && bin.depth <= capacity.depth) {
        return slanted && capacity.keptWhole ? { ...capacity, slanted: true } : capacity;
      }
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
      reachFor,
      keptWhole,
      splitGrids,
      appSplitMode,
    ]
  );
}
