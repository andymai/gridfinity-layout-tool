import type { BinParams } from '@/shared/types/bin';
import type { BinBedFit } from '@/shared/utils/binSplitFit';
import { binSplitCuts } from '@/shared/utils/splitFootCells';
import type { SplitMode } from '@/shared/utils/splitPositions';

/** Cut planes for a bin too large to print in one piece. */
export interface BinSplit {
  readonly cutPlanesX: number[];
  readonly cutPlanesY: number[];
  readonly totalPieceCount: number;
  /** The bed the bin is split for, so a removable divider is cut to fit too. */
  readonly printBed: { readonly widthMm: number; readonly depthMm: number };
}

/**
 * Cut planes for `params` against the print bed, or null when the bin prints
 * whole. Mirrors the bin designer's `downloadSplit`, so a bin in a ZIP of many
 * arrives in the same pieces as it would alone.
 *
 * `fit` is `binBedFit` against that bed: it charges the bin's overhang and
 * reads the design's split switch.
 */
export function planBinSplit(
  params: BinParams,
  fit: BinBedFit,
  printBed: BinSplit['printBed'],
  appSplitMode: SplitMode
): BinSplit | null {
  const maxGrid = fit.chunk;
  if (params.width <= maxGrid.width && params.depth <= maxGrid.depth) return null;
  return { ...binSplitCuts(params, maxGrid, appSplitMode), printBed };
}
