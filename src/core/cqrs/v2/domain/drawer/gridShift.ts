import type { Drawer } from '@/core/types';
import type { GridShiftChange } from '@/core/cqrs/events/drawerEvents';

/** A zero shift is an absent key, so a layout that never had one keeps its stored shape. */
export function storeGridShift(drawer: Drawer, shift: GridShiftChange): void {
  if ('gridShiftX' in shift) {
    if (shift.gridShiftX === undefined) delete drawer.gridShiftX;
    else drawer.gridShiftX = shift.gridShiftX;
  }
  if ('gridShiftY' in shift) {
    if (shift.gridShiftY === undefined) delete drawer.gridShiftY;
    else drawer.gridShiftY = shift.gridShiftY;
  }
}
