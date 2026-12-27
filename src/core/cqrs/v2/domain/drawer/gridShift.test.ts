import { describe, expect, it } from 'vitest';
import { gridUnits, heightUnits, mm } from '@/core/types';
import type { Drawer } from '@/core/types';
import { storeGridShift } from './gridShift';

const drawer = (shift: Partial<Drawer> = {}): Drawer => ({
  width: gridUnits(4),
  depth: gridUnits(4),
  height: heightUnits(6),
  ...shift,
});

describe('storeGridShift', () => {
  it('stores the axes that it gets', () => {
    const target = drawer({ gridShiftX: mm(3) });
    storeGridShift(target, { gridShiftX: mm(5), gridShiftY: mm(-2) });
    expect(target).toEqual(drawer({ gridShiftX: mm(5), gridShiftY: mm(-2) }));
  });

  it('removes the key of an axis that goes back to zero', () => {
    const target = drawer({ gridShiftX: mm(3), gridShiftY: mm(4) });
    storeGridShift(target, { gridShiftX: undefined });
    expect('gridShiftX' in target).toBe(false);
    expect(target.gridShiftY).toBe(4);
  });

  it('leaves an axis that it does not get', () => {
    const target = drawer({ gridShiftX: mm(3) });
    storeGridShift(target, {});
    expect(target).toEqual(drawer({ gridShiftX: mm(3) }));
  });
});
