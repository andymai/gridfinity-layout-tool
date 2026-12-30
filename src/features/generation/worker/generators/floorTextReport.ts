/**
 * Whether the build leaves the floor text out because no clear stretch of the
 * floor holds it. The part prints with a blank floor and nothing in the mesh
 * says so, so the answer goes with each mesh and file, as `labelTextFit` does
 * for the label tabs.
 */

import type { BinParams } from '@/shared/types/bin';
import { computeFloorTextLayout, floorTextApplies } from './floorTextLayout';
import { deriveDimensions } from './pipeline/context';

export function floorTextReport(params: BinParams): { readonly floorTextOmitted?: true } {
  try {
    const dim = deriveDimensions(params, false);
    const omitted = floorTextApplies(params, dim) && computeFloorTextLayout(params, dim) === null;
    return omitted ? { floorTextOmitted: true } : {};
  } catch {
    // A failed report must not cost the user the mesh or the file it comes with.
    return {};
  }
}
