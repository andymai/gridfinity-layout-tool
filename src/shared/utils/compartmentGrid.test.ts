import { describe, it, expect } from 'vitest';
import {
  compartmentsAreAdjacent,
  crossingHalfSpan,
  dividersFit,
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

  it('widens what a divider takes up on a line as it turns away from square', () => {
    expect(crossingHalfSpan(1.2, 40, 0)).toBe(0.6);
    expect(crossingHalfSpan(1.2, 40, -40)).toBeCloseTo(0.6 * Math.SQRT2, 9);
    expect(crossingHalfSpan(1.2, 40, 40 * Math.sqrt(3))).toBeCloseTo(1.2, 9);
    expect(crossingHalfSpan(1.2, 0, 5)).toBe(0.6);
  });

  it('fits dividers only where every cell is two dividers wide on both axes', () => {
    const grid = { cols: 2, rows: 1, thickness: 2 };
    expect(dividersFit(grid, 10, 4)).toBe(true);
    expect(dividersFit(grid, 9.9, 4)).toBe(false);
    expect(dividersFit(grid, 10, 3.9)).toBe(false);
  });

  it('tells compartments that share an edge from those that do not', () => {
    const row = { cols: 3, rows: 1, cells: [0, 1, 2] };
    expect(compartmentsAreAdjacent(row, 0, 1)).toBe(true);
    expect(compartmentsAreAdjacent(row, 0, 2)).toBe(false);
    expect(compartmentsAreAdjacent({ cols: 1, rows: 2, cells: [0, 1] }, 1, 0)).toBe(true);
  });
});
