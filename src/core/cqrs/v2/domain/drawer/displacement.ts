/**
 * Shared displacement rule for drawer-boundary changes: a bin is displaced to
 * staging when its footprint no longer fits the drawer — out of the W×D
 * bounds, or outside the outline when one is set. Used by `drawer.update`
 * (resize) and `drawer.setOutline` so the two commands can never disagree,
 * and mirrored by the legacy store action.
 *
 * The outline is read through the shared grid↔perimeter frame, so
 * any frame-affecting edit — outline, fractional edge, manual grid shift,
 * baseplate padding — displaces exactly the bins whose sockets the printed
 * plate loses.
 */

import type { Bin, BinId, Drawer, StoredBaseplateParams } from '@/core/types';
import { gridUnits } from '@/core/types';
import { STAGING_ID } from '@/core/constants';
import type { BinShift } from '@/core/cqrs/events/drawerEvents';
import { footprintRects } from '@/shared/utils/binShape';
import { isFootprintInsideOutline } from '@/shared/utils/drawerOutlineGeometry';
import { drawerFrameOutline } from '@/shared/utils/outlineFrame';

export function computeDisplacedBins(
  bins: readonly Bin[],
  drawer: Pick<
    Drawer,
    | 'width'
    | 'depth'
    | 'outline'
    | 'fractionalEdgeX'
    | 'fractionalEdgeY'
    | 'gridShiftX'
    | 'gridShiftY'
  >,
  baseplateParams: StoredBaseplateParams | undefined,
  gridUnitMm: number,
  // Depth-axis pitch for a non-square grid; defaults to the X pitch (square).
  gridUnitMmY: number = gridUnitMm
): BinId[] {
  const width = drawer.width as number;
  const depth = drawer.depth as number;
  const frameOutline = drawerFrameOutline(drawer, baseplateParams, gridUnitMm, gridUnitMmY);
  return bins
    .filter((bin) => {
      if (bin.layerId === STAGING_ID) return false;
      if (
        (bin.x as number) < 0 ||
        (bin.y as number) < 0 ||
        (bin.x as number) + (bin.width as number) > width ||
        (bin.y as number) + (bin.depth as number) > depth
      ) {
        return true;
      }
      return (
        frameOutline !== undefined &&
        !footprintRects(bin).every((r) =>
          isFootprintInsideOutline(r, frameOutline, gridUnitMm, gridUnitMmY)
        )
      );
    })
    .map((b) => b.id);
}

const EPS_MM = 1e-6;

/** The placed bins whose explicit overhang reaches past the padded plate. */
export function overhangsPastPlate(
  bins: readonly Bin[],
  { width, depth }: Pick<Drawer, 'width' | 'depth'>,
  baseplateParams: StoredBaseplateParams | undefined,
  gridUnitMm: number,
  gridUnitMmY: number
): BinId[] {
  const past = (reach: number, roomMm: number, padding: number | undefined): boolean =>
    reach > roomMm + Math.max(0, padding ?? 0) + EPS_MM;
  return bins
    .filter(({ layerId, overhang, ...bin }) => {
      if (layerId === STAGING_ID || overhang === undefined || overhang.enabled === false) {
        return false;
      }
      const right = (width - bin.x - bin.width) * gridUnitMm;
      const back = (depth - bin.y - bin.depth) * gridUnitMmY;
      return (
        past(overhang.left, bin.x * gridUnitMm, baseplateParams?.paddingLeft) ||
        past(overhang.right, right, baseplateParams?.paddingRight) ||
        past(overhang.front, bin.y * gridUnitMmY, baseplateParams?.paddingFront) ||
        past(overhang.back, back, baseplateParams?.paddingBack)
      );
    })
    .map((bin) => bin.id);
}

export const shiftedBins = (bins: readonly Bin[], shift: BinShift | undefined): readonly Bin[] =>
  shift === undefined
    ? bins
    : bins.map((bin) =>
        bin.layerId === STAGING_ID
          ? bin
          : { ...bin, x: gridUnits(bin.x + shift.x), y: gridUnits(bin.y + shift.y) }
      );

export function settleBins(
  bins: Bin[],
  displacedBinIds: readonly BinId[],
  shift: BinShift | undefined,
  droppedOverhangIds: readonly BinId[] = []
): void {
  const displaced = new Set(displacedBinIds);
  const dropped = new Set(droppedOverhangIds);
  for (const bin of bins) {
    if (dropped.has(bin.id)) delete bin.overhang;
    if (displaced.has(bin.id)) {
      bin.layerId = STAGING_ID;
    } else if (shift !== undefined && bin.layerId !== STAGING_ID) {
      bin.x = gridUnits(bin.x + shift.x);
      bin.y = gridUnits(bin.y + shift.y);
    }
  }
}
