import { STAGING_ID } from '@/core/constants';
import { designId } from '@/core/types';
import type { Bin, Layout } from '@/core/types';
import { linkedDesignFacts } from '@/shared/utils/placedSlant';
import { hasDesignSize } from '@/shared/utils/placementTurn';
import { canPlaceBin } from '@/shared/utils/validation';

/**
 * Why the bin cannot be the design, or null when it can. The command links a
 * bin to any id, because the editor asks about a size that differs after it
 * links. A change set has no later question, so it links only what prints
 * right as it is.
 *
 * `before` is the layout without this update. `canPlaceBin` passes each
 * problem that the bin has already in the layout that it reads, so the layout
 * with the link in it would pass every problem of the link.
 */
export function linkProblem(design: string, bin: Bin, before: Layout): string | null {
  const facts = linkedDesignFacts(designId(design));
  if (facts === undefined) {
    return `No saved design has the id "${design}". list_my_designs gives the ids.`;
  }
  const { width, depth, height } = facts;
  if (width === undefined || depth === undefined || height === undefined) {
    return `"${design}" is not a bin design with a size, so no bin links to it here.`;
  }
  if (!hasDesignSize(bin, facts)) {
    return `The design is ${width} x ${depth} x ${height}, and the bin is ${bin.width} x ${bin.depth} x ${bin.height}. Set width, depth and height in this updateBin to the size of the design, or name a design of the size of the bin.`;
  }
  if (bin.layerId === STAGING_ID) return null;
  const placed = canPlaceBin(bin, bin.layerId, before, bin.id);
  return placed.valid ? null : `The bin has no room for this design where it is: ${placed.reason}.`;
}
