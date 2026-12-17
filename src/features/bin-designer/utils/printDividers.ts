/** What the dividers of a compartment grid cover in plan, as the worker builds them. */

import type { BinParams } from '@/features/bin-designer/types';
import { fourSidedCavities } from '@/shared/utils/cavityCorners';
import { dividerConstruction, type CompartmentInterior } from '@/shared/utils/compartmentCavities';
import { intersectRegions, regionArea, type ConvexRegion } from '@/shared/utils/convexRegion';
import { dividerFootprints } from '@/shared/utils/dividerRuns';
import { resolveCompartmentDividerHeight } from '@/shared/utils/slotMath';
import { boundsOf, regionOf, withoutOverlap, type Rect } from './printRegions';

/** The area (mm²) that the dividers cover within a rectangle. Null where the bin has none. */
export function dividerSection(
  params: BinParams,
  interior: CompartmentInterior
): ((within: Rect) => number) | null {
  const { innerW, innerD, interiorHeight } = interior;
  const { compartments } = params;
  const construction = dividerConstruction(params, interior);
  if (construction === 'none') return null;
  if (construction === 'cut') {
    const cavities = fourSidedCavities(compartments, innerW, innerD)?.values() ?? [];
    const open = areaWithin([...cavities].map(({ bl, br, tr, tl }) => [bl, br, tr, tl]));
    return (within) =>
      Math.max(0, within.x1 - within.x0) * Math.max(0, within.y1 - within.y0) - open(within);
  }
  const height = resolveCompartmentDividerHeight(compartments.dividerHeight, interiorHeight);
  // A leaning divider stands further out the lower it is cut: its middle speaks for all of it.
  return areaWithin(withoutOverlap(dividerFootprints(compartments, innerW, innerD, height / 2)));
}

/** For regions that do not overlap. */
function areaWithin(regions: readonly ConvexRegion[]): (within: Rect) => number {
  const parts = regions.map((region) => ({
    region,
    area: regionArea(region),
    bounds: boundsOf(region),
  }));
  return (within) => {
    if (within.x1 <= within.x0 || within.y1 <= within.y0) return 0;
    const outline = regionOf(within);
    return parts.reduce((sum, { region, area, bounds }) => {
      const inside =
        bounds.x0 >= within.x0 &&
        bounds.x1 <= within.x1 &&
        bounds.y0 >= within.y0 &&
        bounds.y1 <= within.y1;
      return sum + (inside ? area : regionArea(intersectRegions(region, outline)));
    }, 0);
  };
}
