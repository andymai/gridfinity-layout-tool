import type { Layout } from '@/core/types';
import { gridUnits } from '@/core/types';
import { footprintRects } from '@/shared/utils/binShape';
import { canPlaceFootprint } from '@/shared/utils/validationPlacement';

let last: { readonly layout: Layout; readonly room: boolean } | null = null;

/** The first cell of the lowest layer that no bin takes, so a full drawer costs one test for each bin. */
function findRoom(layout: Layout): boolean {
  const lowest = layout.layers.at(0);
  if (lowest === undefined) return false;
  const taken = new Set<string>();
  for (const bin of layout.bins) {
    if (bin.layerId !== lowest.id) continue;
    for (const { x, y, width, depth } of footprintRects(bin)) {
      for (let column = Math.floor(x); column < x + width; column++) {
        for (let row = Math.floor(y); row < y + depth; row++) taken.add(`${column}:${row}`);
      }
    }
  }
  const one = gridUnits(1);
  for (let x = 0; x + 1 <= layout.drawer.width; x++) {
    for (let y = 0; y + 1 <= layout.drawer.depth; y++) {
      if (taken.has(`${x}:${y}`)) continue;
      const cell = { x: gridUnits(x), y: gridUnits(y), width: one, depth: one };
      if (canPlaceFootprint(cell, lowest.id, layout).valid) return true;
    }
  }
  return false;
}

/** The lowest layer has a free cell. The answer stays for the same layout, because each store change asks. */
export function hasRoom(layout: Layout): boolean {
  if (last?.layout !== layout) last = { layout, room: findRoom(layout) };
  return last.room;
}
