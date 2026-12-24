import { STAGING_ID } from '@/core/constants';
import { binId, designId } from '@/core/types';
import type { BinId, DesignId, Layout } from '@/core/types';
import { linkedDesignFacts } from '@/shared/utils/placedSlant';
import { wellFormedCellMask } from '@/shared/utils/binShape';
import { hasDesignSize } from '@/shared/utils/placementTurn';
import { canPlaceBin } from '@/shared/utils/validationPlacement';
import type { PlanBin } from './planInput';

/** The id that a plan gives its bin at `index`, where each bin of a count has its own index. */
export const planBinId = (index: number): BinId => binId(`plan-bin-${index + 1}`);

/** The design that each planned bin names, by the id that the plan gives the bin. */
export function planDesigns(bins: readonly PlanBin[]): ReadonlyMap<BinId, DesignId> {
  const designs = new Map<BinId, DesignId>();
  bins
    .flatMap((bin) => Array.from({ length: bin.count ?? 1 }, () => bin.design))
    .forEach((design, index) => {
      if (design !== undefined) designs.set(planBinId(index), designId(design));
    });
  return designs;
}

/** The ids that the plan gives its bins with `stackingLip: false`. */
export function planNoLipBins(bins: readonly PlanBin[]): ReadonlySet<BinId> {
  return new Set(
    bins
      .flatMap((bin) => Array.from({ length: bin.count ?? 1 }, () => bin.stackingLip === false))
      .flatMap((noLip, index) => (noLip ? [planBinId(index)] : []))
  );
}

/**
 * Links each planned bin to the design that it names, where this device holds
 * that design at the bin's size and the layout takes the bin with the
 * design's own facts, such as a slant or a custom shape. Each other bin stays a plain bin.
 */
export function linkPlanDesigns(
  layout: Layout,
  designs: ReadonlyMap<BinId, DesignId>
): { readonly layout: Layout; readonly unlinked: number } {
  let bins = layout.bins;
  let unlinked = 0;
  for (const [id, design] of designs) {
    const bin = bins.find((candidate) => candidate.id === id);
    if (bin === undefined) continue;
    const facts = linkedDesignFacts(design);
    const shape = wellFormedCellMask(facts?.cellMask);
    const linked = { ...bin, linkedDesignId: design, ...(shape ? { cellMask: shape } : {}) };
    const takes =
      facts !== undefined &&
      hasDesignSize(bin, facts) &&
      (bin.layerId === STAGING_ID ||
        canPlaceBin(linked, bin.layerId, { ...layout, bins }, bin.id).valid);
    if (takes) {
      bins = bins.map((candidate) => (candidate.id === id ? linked : candidate));
    } else unlinked += 1;
  }
  return { layout: bins === layout.bins ? layout : { ...layout, bins }, unlinked };
}
