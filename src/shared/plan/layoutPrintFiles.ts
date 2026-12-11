import type { Bin, DesignId, Layout } from '@/core/types';
import type { BinParams } from '@/shared/types/bin';
import { countBinExports } from '@/shared/utils/placedBinExport';

/**
 * The most bin files that one layout print file link makes. One GET makes
 * the whole ZIP, within the function's time and memory.
 */
export const LAYOUT_FILE_BIN_FILES_MAX = 16;

/** The most label plates in one link. Plates repeat for each placed bin, not for each file. */
export const LAYOUT_FILE_LABEL_PLATES_MAX = 120;

export function linkedDesignIds<Id extends string>(
  bins: readonly { readonly linkedDesignId?: Id }[]
): Id[] {
  return [...new Set(bins.flatMap((bin) => bin.linkedDesignId ?? []))];
}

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

export function layoutFileTooLarge(work: {
  readonly binFiles: number;
  readonly labelPlates: number;
}): string | null {
  if (work.binFiles > LAYOUT_FILE_BIN_FILES_MAX) {
    return `The layout export makes ${work.binFiles} bin files, and one print file link makes ${LAYOUT_FILE_BIN_FILES_MAX} at most.`;
  }
  if (work.labelPlates > LAYOUT_FILE_LABEL_PLATES_MAX) {
    return `The layout export makes ${work.labelPlates} label plates, and one print file link makes ${LAYOUT_FILE_LABEL_PLATES_MAX} at most.`;
  }
  return null;
}
