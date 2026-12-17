/** What the dividers of a compartment grid cover in plan, as the worker builds them. */

import type { BinParams } from '@/features/bin-designer/types';
import { fourSidedCavities } from '@/shared/utils/cavityCorners';
import { dividerConstruction, type CompartmentInterior } from '@/shared/utils/compartmentCavities';
import { intersectRegions, regionArea, type ConvexRegion } from '@/shared/utils/convexRegion';
import { hasDividerLean } from '@/shared/utils/dividerOverrides';
import { dividerFootprints } from '@/shared/utils/dividerRuns';
import { boundsOf, regionOf, withoutOverlap, type Rect } from './printRegions';

/**
 * The area (mm²) that the dividers cover within a rectangle, `below` mm under
 * their top. Null where the bin has none.
 */
export function dividerSection(
  params: BinParams,
  interior: CompartmentInterior
): ((within: Rect, below: number) => number) | null {
  const { innerW, innerD } = interior;
  const { compartments } = params;
  const construction = dividerConstruction(params, interior);
  if (construction === 'none') return null;
  if (construction === 'cut') {
    const cavities = fourSidedCavities(compartments, innerW, innerD)?.values() ?? [];
    const open = areaWithin([...cavities].map(({ bl, br, tr, tl }) => [bl, br, tr, tl]));
    return (within) =>
      Math.max(0, within.x1 - within.x0) * Math.max(0, within.y1 - within.y0) - open(within);
  }
  const at = (below: number): ((within: Rect) => number) =>
    areaWithin(withoutOverlap(dividerFootprints(compartments, innerW, innerD, below)));
  if (!hasDividerLean(compartments)) return at(0);
  // Two that lean into each other cross at one height and stand apart at another.
  const sections = new Map<number, (within: Rect) => number>();
  return (within, below) => {
    const section = sections.get(below) ?? at(below);
    sections.set(below, section);
    return section(within);
  };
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
