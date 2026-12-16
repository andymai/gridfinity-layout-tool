import { describe, expect, it } from 'vitest';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import type { BinParams } from '@/shared/types/bin';
import { buildOverrideLookup, type DividerOverride } from '@/shared/types/bin';
import {
  cavityCorners,
  compartmentsAreFourSided,
  compartmentsBakeIntoShell,
  compartmentsCanBeBuilt,
} from './compartmentCavities';

const bin = (
  compartments: Partial<BinParams['compartments']>,
  more: Partial<BinParams> = {}
): BinParams => ({
  ...DEFAULT_BIN_PARAMS,
  wallThickness: 1.6,
  compartments: { ...DEFAULT_BIN_PARAMS.compartments, thickness: 1.2, rows: 1, ...compartments },
  ...more,
});

const ROOMY = { innerW: 40, innerD: 40, interiorHeight: 20, collarHeight: 0 };

describe('compartmentsBakeIntoShell', () => {
  const halves = { cols: 2, cells: [0, 1] };

  it('cuts upright full-height dividers between rectangles', () => {
    expect(compartmentsBakeIntoShell(bin(halves), ROOMY)).toBe(true);
    expect(compartmentsBakeIntoShell(bin({ ...halves, dividerHeight: 20 }), ROOMY)).toBe(true);
    expect(compartmentsBakeIntoShell(bin({ cols: 2, cells: [0, 0] }), ROOMY)).toBe(false);
  });

  it('leaves to the divider walls what a pocket cut to the rim cannot express', () => {
    expect(compartmentsBakeIntoShell(bin({ ...halves, dividerHeight: 19 }), ROOMY)).toBe(false);
    expect(compartmentsBakeIntoShell(bin(halves), { ...ROOMY, collarHeight: 3 })).toBe(false);
    const leaning = [
      { compartmentA: 0, compartmentB: 1, offsetStart: 0, offsetEnd: 0, rakeDeg: 10 },
    ];
    expect(compartmentsBakeIntoShell(bin({ ...halves, dividerOverrides: leaning }), ROOMY)).toBe(
      false
    );
    const parallel = [offset(0, 1, -10, 10), offset(0, 2, -10, 10)];
    const quarters = { cols: 2, rows: 2, cells: [0, 1, 2, 3], dividerOverrides: parallel };
    expect(compartmentsBakeIntoShell(bin(quarters), ROOMY)).toBe(false);
    expect(compartmentsAreFourSided(bin(quarters), ROOMY.innerW, ROOMY.innerD)).toBe(false);
    const corner = { cols: 2, rows: 2, cells: [0, 0, 0, 1] };
    expect(compartmentsBakeIntoShell(bin(corner), ROOMY)).toBe(false);
  });
});

const offset = (
  compartmentA: number,
  compartmentB: number,
  offsetStart: number,
  offsetEnd: number
): DividerOverride => ({ compartmentA, compartmentB, offsetStart, offsetEnd });

describe('cavityCorners', () => {
  type Point = [number, number];
  const corners = (params: BinParams, id: number) => {
    const found = cavityCorners(
      params,
      ROOMY.innerW,
      ROOMY.innerD,
      id,
      buildOverrideLookup(params.compartments.dividerOverrides)
    );
    if (!found) throw new Error(`no compartment ${id}`);
    return found;
  };
  const distance = ([x, y]: Point, [ax, ay]: Point, [bx, by]: Point): number =>
    Math.abs((bx - ax) * (y - ay) - (by - ay) * (x - ax)) / Math.hypot(bx - ax, by - ay);

  it('leaves a divider as thick as set, square to it, whatever the angles that meet', () => {
    const quarters = bin({
      cols: 2,
      rows: 2,
      cells: [0, 1, 2, 3],
      dividerOverrides: [
        offset(0, 1, -9, 5),
        offset(2, 3, 5, -4),
        offset(0, 2, 6, -2),
        offset(1, 3, -2, 8),
      ],
    });
    const [a, b, c, d] = [0, 1, 2, 3].map((id) => corners(quarters, id));
    for (const [point, from, to] of [
      [b.bl, a.br, a.tr],
      [b.tl, a.br, a.tr],
      [d.bl, c.br, c.tr],
      [d.tl, c.br, c.tr],
      [c.bl, a.tl, a.tr],
      [c.br, a.tl, a.tr],
      [d.bl, b.tl, b.tr],
      [d.br, b.tl, b.tr],
    ]) {
      expect(distance(point, from, to)).toBeCloseTo(1.2, 9);
    }
  });

  it('puts the divider on the line between its two offsets', () => {
    const halves = bin({ cols: 2, cells: [0, 1], dividerOverrides: [offset(0, 1, -9, 5)] });
    const [a, b] = [corners(halves, 0), corners(halves, 1)];
    expect((a.br[0] + b.bl[0]) / 2).toBeCloseTo(-9, 9);
    expect((a.tr[0] + b.tl[0]) / 2).toBeCloseTo(5, 9);
    expect([a.bl, a.tl, b.br, b.tr]).toEqual([
      [-20, -20],
      [-20, 20],
      [20, -20],
      [20, 20],
    ]);
  });
});

describe('compartmentsCanBeBuilt', () => {
  // Cells of 2.1 mm between 1.2 mm dividers, under the 2.4 mm that a wall needs.
  const tight = { ...ROOMY, innerW: 12 };
  const merged = { cols: 4, cells: [0, 0, 1, 1] };

  it('takes narrow cells that merge into cavities wide enough to cut', () => {
    expect(compartmentsCanBeBuilt(bin(merged), tight)).toBe(true);
    expect(compartmentsCanBeBuilt(bin({ cols: 4, cells: [0, 1, 2, 3] }), tight)).toBe(false);
  });

  it('holds the walls of a grid that cannot be cut to the cell rule', () => {
    const short = bin({ ...merged, dividerHeight: 5 });
    expect(compartmentsCanBeBuilt(short, tight)).toBe(false);
    expect(compartmentsCanBeBuilt(short, ROOMY)).toBe(true);
  });
});
