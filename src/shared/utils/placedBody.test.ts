import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Bin } from '@/core/types';
import { designId, gridUnits, heightUnits, mm } from '@/core/types';
import { createTestBin, createTestLayout, resetAllStores } from '@/test/testUtils';
import { registerLinkedSlantResolver } from './linkedDesignFacts';
import type { LinkedSlantFacts } from './linkedDesignFacts';
import { placedOutsideMm } from './placedBody';

const layout = createTestLayout();
const DESIGN = designId('d1');
const DESIGN_REACH = { left: 5, right: 2, front: 0, back: 1 };

const withDesign = (facts: LinkedSlantFacts): void =>
  registerLinkedSlantResolver((id) => (id === DESIGN ? facts : undefined));

const bin = (width: number, depth: number, overrides: Partial<Bin> = {}): Bin =>
  createTestBin({
    width: gridUnits(width),
    depth: gridUnits(depth),
    height: heightUnits(3),
    ...overrides,
  });

beforeEach(() => {
  resetAllStores();
});

afterEach(() => {
  registerLinkedSlantResolver(null);
});

describe('placedOutsideMm', () => {
  it('is null for a bin that stays in its cells', () => {
    expect(placedOutsideMm(bin(2, 1), layout)).toBeNull();
    withDesign({ width: 2, depth: 1 });
    expect(placedOutsideMm(bin(2, 1, { linkedDesignId: DESIGN }), layout)).toBeNull();
  });

  it('adds a reach of its own, which replaces the overhang of the design', () => {
    withDesign({ width: 2, depth: 1, overhangMm: DESIGN_REACH });
    const overhang = { left: 7, right: 3, front: 4, back: 0 };
    expect(placedOutsideMm(bin(2, 1, { linkedDesignId: DESIGN, overhang }), layout)).toEqual({
      width: 94,
      depth: 46,
      leans: false,
    });
  });

  it('turns the overhang of the design with a quarter turned bin', () => {
    withDesign({ width: 3, depth: 1, overhangMm: DESIGN_REACH });
    expect(placedOutsideMm(bin(3, 1, { linkedDesignId: DESIGN }), layout)).toEqual({
      width: 133,
      depth: 43,
      leans: false,
    });
    expect(placedOutsideMm(bin(1, 3, { linkedDesignId: DESIGN }), layout)).toEqual({
      width: 43,
      depth: 133,
      leans: false,
    });
  });

  it('takes the lean before the overhang of the design', () => {
    withDesign({ width: 2, depth: 1, height: 3, overhangMm: DESIGN_REACH });
    const slant = { angleDeg: 20, side: 'back' as const };
    const outside = placedOutsideMm(bin(2, 1, { linkedDesignId: DESIGN, slant }), layout);
    expect(outside).toMatchObject({ width: 84, leans: true });
    expect(outside?.depth).toBeCloseTo(47.9, 1);
  });

  it('measures the depth in its own grid unit', () => {
    const overhang = { left: 1, right: 0, front: 0, back: 2 };
    const oblong = createTestLayout({ gridUnitMmY: mm(50) });
    expect(placedOutsideMm(bin(2, 2, { overhang }), oblong)).toMatchObject({
      width: 85,
      depth: 102,
    });
  });
});
