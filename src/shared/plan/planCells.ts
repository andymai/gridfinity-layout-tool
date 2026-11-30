import { gridUnits } from '@/core/types';
import type { Layout } from '@/core/types';
import type { FitRect } from '@/shared/utils/findFirstFit';
import { resolveRestingStack } from '@/shared/utils/restingStack';
import { insideDrawer } from '@/shared/utils/validationPlacement';

/** For each cell, front-left first: -1 outside the drawer's shape, else 0. */
export function drawerCells(layout: Layout, step: number): Float64Array {
  const cols = Math.round(layout.drawer.width / step);
  const rows = Math.round(layout.drawer.depth / step);
  const cells = new Float64Array(cols * rows);
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const cell = { x: gridUnits(x * step), y: gridUnits(y * step), width: gridUnits(step) };
      if (!insideDrawer({ ...cell, depth: gridUnits(step) }, layout).valid)
        cells[y * cols + x] = -1;
    }
  }
  return cells;
}

/**
 * For each cell of a layer: -1 outside the drawer, else the height that a bin
 * there would rest at, on the plate or on the lower bins.
 */
export function restingLevels(
  layout: Layout,
  layer: number,
  step: number,
  inside: Float64Array
): Float64Array {
  const cols = Math.round(layout.drawer.width / step);
  const level = inside.slice();
  if (layer === 1) return level;
  const lower = new Set(layout.layers.slice(0, layer - 1).map((l) => l.id));
  const stack = resolveRestingStack(layout.bins, layout.layers);
  for (const bin of layout.bins) {
    if (!lower.has(bin.layerId)) continue;
    const top = stack.bins.get(bin.id)?.stackTop ?? 0;
    for (let y = Math.round(bin.y / step); y < Math.round((bin.y + bin.depth) / step); y++) {
      for (let x = Math.round(bin.x / step); x < Math.round((bin.x + bin.width) / step); x++) {
        if (level[y * cols + x] >= 0) level[y * cols + x] = Math.max(level[y * cols + x], top);
      }
    }
  }
  return level;
}

/**
 * Whether a rectangle on `layer` lies inside the drawer, clear of the layer's
 * bins, and low enough that a bin of `height` on whatever is below stays
 * under the drawer: canPlaceBin's rules for a plan bin, from a summed-area
 * table.
 */
export function roomFor(
  layout: Layout,
  layer: number,
  height: number,
  step: number,
  inside: Float64Array
): (rect: FitRect) => boolean {
  const cols = Math.round(layout.drawer.width / step);
  const rows = Math.round(layout.drawer.depth / step);
  const level = restingLevels(layout, layer, step, inside);
  const blocked = level.map((l) => (l < 0 || l + height > layout.drawer.height + 1e-9 ? 1 : 0));
  const on = layout.layers[layer - 1].id;
  for (const bin of layout.bins) {
    if (bin.layerId !== on) continue;
    for (let y = Math.round(bin.y / step); y < Math.round((bin.y + bin.depth) / step); y++) {
      for (let x = Math.round(bin.x / step); x < Math.round((bin.x + bin.width) / step); x++) {
        blocked[y * cols + x] = 1;
      }
    }
  }
  const sums = new Uint32Array((cols + 1) * (rows + 1));
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      sums[(y + 1) * (cols + 1) + x + 1] =
        blocked[y * cols + x] +
        sums[y * (cols + 1) + x + 1] +
        sums[(y + 1) * (cols + 1) + x] -
        sums[y * (cols + 1) + x];
    }
  }
  return (rect) => {
    const [x0, y0] = [Math.round(rect.x / step), Math.round(rect.y / step)];
    const [x1, y1] = [x0 + Math.round(rect.width / step), y0 + Math.round(rect.depth / step)];
    return (
      sums[y1 * (cols + 1) + x1] -
        sums[y0 * (cols + 1) + x1] -
        sums[y1 * (cols + 1) + x0] +
        sums[y0 * (cols + 1) + x0] ===
      0
    );
  };
}
