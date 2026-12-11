import type { Bin, DesignId, Layout } from '@/core/types';
import type { BinParams } from '@/shared/types/bin';
import { countBinExports } from '@/shared/utils/placedBinExport';

/**
 * The most bin files that one layout print file link makes. One GET makes
 * the whole ZIP, within the function's time and memory.
 */
export const LAYOUT_FILE_BIN_FILES_MAX = 16;

/** The ids of the designs that the bins link to, each once, in bin order. */
export function linkedDesignIds<Id extends string>(
  bins: readonly { readonly linkedDesignId?: Id }[]
): Id[] {
  return [...new Set(bins.flatMap((bin) => bin.linkedDesignId ?? []))];
}

/** How many bin files the layout export makes, as its planner groups the bins. */
export function countLayoutBinFiles(
  layout: Pick<Layout, 'drawer' | 'baseplateParams' | 'magnetAnchor' | 'lowProfileBase'> & {
    readonly bins: readonly Bin[];
  },
  paramsOf: (id: DesignId) => BinParams | null
): number {
  return countBinExports(layout.bins, paramsOf, {
    drawer: layout.drawer,
    baseplate: layout.baseplateParams,
    magnetAnchor: layout.magnetAnchor,
    lowProfileBase: layout.lowProfileBase,
  });
}

export function tooManyBinFiles(count: number): string | null {
  return count > LAYOUT_FILE_BIN_FILES_MAX
    ? `The layout export makes ${count} bin files, and one print file link makes ${LAYOUT_FILE_BIN_FILES_MAX} at most.`
    : null;
}
