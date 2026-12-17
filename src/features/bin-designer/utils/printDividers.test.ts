import { describe, expect, it } from 'vitest';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants';
import type { BinParams } from '@/features/bin-designer/types';
import { dividerSection } from './printDividers';

const INTERIOR = { innerW: 80, innerD: 80, interiorHeight: 30, collarHeight: 0 };
const ALL = { x0: -40, x1: 40, y0: -40, y1: 40 };

const quarters = (
  cells: number[],
  thickness: number,
  rest: Partial<BinParams['compartments']> = {}
): BinParams => ({
  ...DEFAULT_BIN_PARAMS,
  compartments: { cols: 2, rows: 2, thickness, cells, ...rest },
});

const moved = (
  compartmentA: number,
  compartmentB: number,
  offsetStart: number,
  offsetEnd = offsetStart,
  rakeDeg = 0
) => ({ compartmentA, compartmentB, offsetStart, offsetEnd, rakeDeg });

const covered = (params: BinParams, within = ALL, below = 0): number | undefined =>
  dividerSection(params, INTERIOR)?.(within, below);

describe('dividerSection', () => {
  it('has none without dividers', () => {
    expect(dividerSection(quarters([0, 0, 0, 0], 4), INTERIOR)).toBeNull();
    const slotted: BinParams = { ...quarters([0, 1, 2, 3], 4), style: 'slotted' };
    expect(dividerSection(slotted, INTERIOR)).toBeNull();
  });

  it.each([
    ['cut', undefined],
    ['built', 6],
  ])('covers the middle of a cross once where the dividers are %s', (_title, dividerHeight) => {
    const params = quarters([0, 1, 2, 3], 4, { dividerHeight });
    expect(covered(params)).toBeCloseTo(2 * 80 * 4 - 4 * 4, 6);
  });

  it('covers a T, whose stem ends in the bar', () => {
    expect(covered(quarters([0, 1, 2, 2], 4, { dividerHeight: 6 }))).toBeCloseTo(
      80 * 4 + 38 * 4,
      6
    );
  });

  it('counts the walls that close the gaps between moved dividers', () => {
    const dividerOverrides = [moved(0, 2, 20), moved(2, 3, 20)];
    const params = quarters([0, 1, 2, 3], 4, { dividerHeight: 6, dividerOverrides });
    expect(covered(params)).toBeCloseTo(704, 6);
  });

  it('gives an angled divider its thickness across the wall', () => {
    const along = { cols: 2, rows: 1, cells: [0, 1], dividerOverrides: [moved(0, 1, -30, 30)] };
    for (const dividerHeight of [undefined, 6]) {
      expect(covered(quarters([], 4, { ...along, dividerHeight }))).toBeCloseTo(4 * 100, -1);
    }
  });

  it.each([0, 10, 20])('follows a leaning divider %s mm below its top', (below) => {
    const along = { cols: 2, rows: 1, cells: [0, 1], dividerOverrides: [moved(0, 1, 0, 0, 45)] };
    const params = quarters([], 4, { ...along, dividerHeight: 20 });
    const width = 4 * Math.SQRT2;
    expect(covered(params, ALL, below)).toBeCloseTo(80 * width, 6);
    const strip = { ...ALL, x0: below - width / 2, x1: below + width / 2 };
    expect(covered(params, strip, below)).toBeCloseTo(80 * width, 6);
  });

  it('covers the place where two dividers lean into each other once', () => {
    const dividerOverrides = [moved(0, 1, 0, 0, 45), moved(1, 2, 0, 0, -45)];
    const params = quarters([], 4, { cols: 3, rows: 1, cells: [0, 1, 2], dividerOverrides });
    const one = 80 * 4 * Math.SQRT2;
    expect(covered(params, ALL, 5)).toBeCloseTo(2 * one, 6);
    expect(covered(params, ALL, 80 / 6)).toBeCloseTo(one, 6);
  });

  it('leaves out what lies outside the walls', () => {
    const params = quarters([0, 1, 2, 3], 4, { dividerHeight: 6 });
    expect(covered(params, { x0: -10, x1: 10, y0: 0, y1: 40 })).toBeCloseTo(20 * 2 + 38 * 4, 6);
  });

  it.each([
    ['cut', undefined],
    ['built', 6],
  ])('covers nothing between walls that lean past each other, %s', (_title, dividerHeight) => {
    const params = quarters([0, 1, 2, 3], 4, { dividerHeight });
    expect(covered(params, { x0: 30, x1: -30, y0: -40, y1: 40 })).toBeCloseTo(0, 9);
    expect(covered(params, { x0: 30, x1: -30, y0: 30, y1: -30 })).toBeCloseTo(0, 9);
  });
});
