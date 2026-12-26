import { useHalfGridModeStore } from '@/core/store';
import type { Layout } from '@/core/types';
import { isFractional } from '@/core/constants';
import { countFillableCells } from '@/shared/utils/fill';

let last: { readonly layout: Layout; readonly half: boolean; readonly room: boolean } | null = null;

/** Whether a fill can add a bin to the lowest layer. The answer stays for the same layout, because each store change asks. */
export function hasRoom(layout: Layout): boolean {
  const half =
    useHalfGridModeStore.getState().halfGridMode ||
    layout.bins.some(({ x, y }) => isFractional(x) || isFractional(y));
  if (last?.layout !== layout || last.half !== half) {
    const lowest = layout.layers.at(0);
    const room = lowest !== undefined && countFillableCells(layout, lowest.id, half) > 0;
    last = { layout, half, room };
  }
  return last.room;
}
