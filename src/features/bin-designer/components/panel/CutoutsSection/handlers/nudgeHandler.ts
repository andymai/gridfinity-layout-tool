import type { Cutout } from '@/features/bin-designer/types';
import { applyCutoutPreview } from '../cutoutHelpers';
import { boardPositionRange, clampToBoardAxis } from '../geometry';
import { cutoutFitsInMask } from '../maskFit';
import { limitMove, spacingField } from '../spacingLimit';
import type { BinBounds } from './types';

/**
 * Where an arrow-key nudge moves the selection, or null when it moves nothing:
 * a locked cutout is in it, it would overhang a shaped board, or it already
 * sits at the keep-apart gap in that direction. A nudge stops at the gap and
 * slides along the edge that blocks it, as a drag does.
 */
export function nudgeUpdates(
  cutouts: readonly Cutout[],
  selection: ReadonlySet<string>,
  dx: number,
  dy: number,
  bounds: BinBounds
): Map<string, Partial<Cutout>> | null {
  if (selection.size === 0) return null;
  if (cutouts.some((c) => selection.has(c.id) && c.locked)) return null;
  const field = bounds.spacing ? spacingField(cutouts, selection, bounds.spacing) : null;
  const by = field ? limitMove(field, { dx: 0, dy: 0 }, { dx, dy }) : { dx, dy };
  if (by.dx === 0 && by.dy === 0) return null;

  const updates = new Map<string, Partial<Cutout>>();
  for (const id of selection) {
    const cutout = cutouts.find((c) => c.id === id);
    if (!cutout) continue;
    const range = boardPositionRange(cutout, bounds.binWidth, bounds.binDepth);
    updates.set(id, {
      x: clampToBoardAxis(cutout.x + by.dx, range.minX, range.maxX),
      y: clampToBoardAxis(cutout.y + by.dy, range.minY, range.maxY),
    });
  }

  // The whole nudge is refused when any cutout would overhang, as a drag sticks
  // at the polygon edge.
  const { cellMask, maskCellSize, meshAssets } = bounds;
  if (cellMask && maskCellSize) {
    for (const [id, patch] of updates) {
      const orig = cutouts.find((c) => c.id === id);
      if (
        orig &&
        !cutoutFitsInMask(applyCutoutPreview(orig, patch), cellMask, maskCellSize, meshAssets)
      ) {
        return null;
      }
    }
  }
  return updates;
}
