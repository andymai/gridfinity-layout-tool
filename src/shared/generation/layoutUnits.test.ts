import { describe, expect, it } from 'vitest';
import { mm } from '@/core/types';
import { layoutUnitsKey, unitsForPlacement } from './layoutUnits';
import type { LayoutUnits } from './layoutUnits';

const SQUARE: LayoutUnits = { gridUnitMm: mm(42), heightUnitMm: mm(7) };
const OBLONG: LayoutUnits = { ...SQUARE, gridUnitMm: mm(60), gridUnitMmY: mm(50) };
const DESIGN = { width: 2, depth: 1 };

describe('unitsForPlacement', () => {
  it('swaps the pitches for a design that stands a quarter turn', () => {
    expect(unitsForPlacement(OBLONG, { width: 1, depth: 2 }, DESIGN)).toEqual({
      ...OBLONG,
      gridUnitMm: 50,
      gridUnitMmY: 60,
    });
  });

  it('keeps the same object where the design stands as designed, or the grid is square', () => {
    expect(unitsForPlacement(OBLONG, DESIGN, DESIGN)).toBe(OBLONG);
    expect(unitsForPlacement(SQUARE, { width: 1, depth: 2 }, DESIGN)).toBe(SQUARE);
    const named = { ...SQUARE, gridUnitMmY: mm(42) };
    expect(unitsForPlacement(named, { width: 1, depth: 2 }, DESIGN)).toBe(named);
  });
});

describe('layoutUnitsKey', () => {
  it('tells the two turns of a non-square grid apart, and one square grid from no other', () => {
    const turned = unitsForPlacement(OBLONG, { width: 1, depth: 2 }, DESIGN);
    expect(layoutUnitsKey(turned)).not.toBe(layoutUnitsKey(OBLONG));
    expect(layoutUnitsKey({ ...SQUARE, gridUnitMmY: mm(42) })).toBe(layoutUnitsKey(SQUARE));
  });
});
