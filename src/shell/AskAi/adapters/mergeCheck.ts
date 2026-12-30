import type { LayoutMerge } from '@/agent/contract/layoutMerge';
import { isOk } from '@/core/result';
import type { Bin, Layout } from '@/core/types';
import { planMergedBin } from '@/features/design-linking';

export function mergeCheck(bins: readonly Bin[], layout: Layout): LayoutMerge {
  const planned = planMergedBin(bins, layout);
  if (!isOk(planned)) {
    const reason = planned.error;
    return {
      outcome: 'refused',
      reason: reason.kind === 'invalid-params' ? { kind: reason.kind } : reason,
    };
  }
  const { params, compartmentCount, warnings } = planned.value;
  return {
    outcome: 'merges',
    width: params.width,
    depth: params.depth,
    height: params.height,
    compartments: compartmentCount,
    fromEmptySpace: warnings.gapCompartmentCount,
    taller: warnings.raisedHeightBinIds.length,
    loseShape: warnings.linkedDesignBinIds.length,
    inTheWay: warnings.trappedBinIds.length,
    inPieces: warnings.splitEnabled,
  };
}
