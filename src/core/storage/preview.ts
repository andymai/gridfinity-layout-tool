/**
 * Layout preview computation.
 *
 * Extracted to its own module to avoid circular dependencies between
 * LayoutManager and SnapshotService (both need preview computation,
 * while LayoutManager also imports from SnapshotService).
 */

import { getGridBins } from '@/shared/utils/bins';
import { footprintRects, isShapedFootprint } from '@/shared/utils/binShape';
import { gridUnits } from '@/core/types';
import type { Layout, LayoutPreview, ThumbnailBin } from '@/core/types';

/**
 * Compute a compact preview summary of a layout.
 *
 * Includes binMap for thumbnail rendering (top-down view of all bins).
 *
 * This is the canonical implementation - use this instead of duplicating
 * preview computation logic elsewhere.
 */
export function computePreview(layout: Layout): LayoutPreview {
  const categoryColors = new Map<string, string>();
  for (const cat of layout.categories) {
    categoryColors.set(cat.id, cat.color);
  }

  const binMap: ThumbnailBin[] = getGridBins(layout.bins).flatMap((bin) => {
    const c = categoryColors.get(bin.category) || '#6B7280';
    const l = bin.label || undefined;
    if (!isShapedFootprint(bin)) return [{ x: bin.x, y: bin.y, w: bin.width, d: bin.depth, c, l }];
    // A custom shape enters as its rectangles, and its label goes on the largest.
    const rects = footprintRects(bin);
    const largest = rects.reduce((a, b) => (b.width * b.depth > a.width * a.depth ? b : a));
    return rects.map((r) => ({
      x: gridUnits(r.x),
      y: gridUnits(r.y),
      w: gridUnits(r.width),
      d: gridUnits(r.depth),
      c,
      l: r === largest ? l : undefined,
    }));
  });

  return {
    drawerWidth: layout.drawer.width,
    drawerDepth: layout.drawer.depth,
    drawerHeight: layout.drawer.height,
    binCount: layout.bins.length,
    layerCount: layout.layers.length,
    binMap,
    baseplateId: layout.activeBaseplateId ?? null,
  };
}
