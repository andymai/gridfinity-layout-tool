import { describe, it, expect } from 'vitest';
import {
  compartmentsAreAdjacent,
  getCompartmentBounds,
  getCompartmentIds,
  isRectangularCompartment,
} from './compartmentGrid';
import type { CompartmentConfig } from '@/shared/types/bin';

const L: CompartmentConfig = {
  cols: 3,
  rows: 2,
  thickness: 1.2,
  cells: [0, 0, 1, 0, 2, 2],
};

describe('compartmentGrid', () => {
  it('lists ids and bounds from the flat cell array', () => {
    expect(getCompartmentIds(L)).toEqual([0, 1, 2]);
    expect(getCompartmentBounds(L, 0)).toEqual({ minCol: 0, maxCol: 1, minRow: 0, maxRow: 1 });
    expect(getCompartmentBounds(L, 9)).toBeNull();
  });

  it('tells an L-shaped compartment from a rectangular one', () => {
    expect(isRectangularCompartment(L, 0)).toBe(false);
    expect(isRectangularCompartment(L, 2)).toBe(true);
  });

  it('tells compartments that share an edge from those that do not', () => {
    const row = { cols: 3, rows: 1, cells: [0, 1, 2] };
    expect(compartmentsAreAdjacent(row, 0, 1)).toBe(true);
    expect(compartmentsAreAdjacent(row, 0, 2)).toBe(false);
    expect(compartmentsAreAdjacent({ cols: 1, rows: 2, cells: [0, 1] }, 1, 0)).toBe(true);
  });
});
