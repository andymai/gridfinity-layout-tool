import { useHalfGridModeStore } from '@/core/store';
import type { Layout } from '@/core/types';
import { gridUnits } from '@/core/types';
import { footprintRects } from '@/shared/utils/binShape';
import { canPlaceFootprint } from '@/shared/utils/validationPlacement';

let last: { readonly layout: Layout; readonly step: number; readonly room: boolean } | null = null;

/** The first cell of the lowest layer that no bin takes, so a full drawer costs one test for each bin. */
function findRoom(layout: Layout, step: number): boolean {
  const lowest = layout.layers.at(0);
  if (lowest === undefined) return false;
  const taken = new Set<string>();
  for (const bin of layout.bins) {
    if (bin.layerId !== lowest.id) continue;
    for (const { x, y, width, depth } of footprintRects(bin)) {
      for (let column = Math.floor(x / step); column * step < x + width; column++) {
        for (let row = Math.floor(y / step); row * step < y + depth; row++)
          taken.add(`${column}:${row}`);
      }
    }
  }
  const side = gridUnits(step);
  for (let column = 0; (column + 1) * step <= layout.drawer.width; column++) {
    for (let row = 0; (row + 1) * step <= layout.drawer.depth; row++) {
      if (taken.has(`${column}:${row}`)) continue;
      const [x, y] = [gridUnits(column * step), gridUnits(row * step)];
      const cell = { x, y, width: side, depth: side };
      if (canPlaceFootprint(cell, lowest.id, layout).valid) return true;
    }
  }
  return false;
}

/** The lowest layer has a free cell, or half cell in half-grid mode. The answer stays for the same layout, because each store change asks. */
export function hasRoom(layout: Layout): boolean {
  const step = useHalfGridModeStore.getState().halfGridMode ? 0.5 : 1;
  if (last?.layout !== layout || last.step !== step) {
    last = { layout, step, room: findRoom(layout, step) };
  }
  return last.room;
}
