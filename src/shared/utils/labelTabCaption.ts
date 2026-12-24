import type { BinParams, TabAnchorSide } from '@/shared/types/bin';
import { dividersRiseIntoLip } from '@/shared/utils/compartmentCavities';
import { lipInnerReachMm } from '@/shared/utils/lipNotchPlan';
import { pullTabWallInset } from '@/shared/utils/pullTabPlan';
import { resolveCompartmentDividerHeight } from '@/shared/utils/slotMath';

/**
 * How much of a shelf's anchor edge something above it hides. An outer row's
 * shelf starts at the wall's inner face, under the stacking lip; an inner
 * row's starts on its divider's centre line, so half the divider covers it
 * wherever the divider rises to the shelf.
 */
export function hiddenAnchorMm(
  params: BinParams,
  row: number,
  anchor: TabAnchorSide,
  wallHeight: number,
  shelfTopZ: number
): number {
  const outer = anchor === 'back' ? row === params.compartments.rows - 1 : row === 0;
  let covered = 0;
  if (outer && params.base.stackingLip) {
    // `innerD` already stands clear of a pull tab's thickened wall.
    covered = lipInnerReachMm(params) - params.wallThickness - pullTabWallInset(params)[anchor];
  } else if (!outer) {
    const dividerTop = resolveCompartmentDividerHeight(
      params.compartments.dividerHeight,
      wallHeight,
      dividersRiseIntoLip(params)
    );
    if (dividerTop >= shelfTopZ - 1e-6) covered = params.compartments.thickness / 2;
  }
  return Math.max(0, covered - (params.label.inset ?? 0));
}
