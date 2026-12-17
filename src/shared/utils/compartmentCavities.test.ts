import { describe, expect, it } from 'vitest';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import type { BinParams } from '@/shared/types/bin';
import type { CellMask } from './cellMask';
import {
  compartmentsBakeIntoShell,
  compartmentsCanBeBuilt,
  dividedInterior,
  dividerConstruction,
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
    const parallel = [1, 2].map((compartmentB) => ({
      compartmentA: 0,
      compartmentB,
      offsetStart: -10,
      offsetEnd: 10,
    }));
    const quarters = { cols: 2, rows: 2, cells: [0, 1, 2, 3], dividerOverrides: parallel };
    expect(compartmentsBakeIntoShell(bin(quarters), ROOMY)).toBe(false);
    const corner = { cols: 2, rows: 2, cells: [0, 0, 0, 1] };
    expect(compartmentsBakeIntoShell(bin(corner), ROOMY)).toBe(false);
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

describe('dividerConstruction', () => {
  const halves = { cols: 2, cells: [0, 1] };
  const corner = { cols: 2, rows: 2, cells: [0, 0, 0, 1] };
  it.each<[string, string, BinParams]>([
    ['cuts', 'cut', bin(halves)],
    ['builds walls for a grid it cannot cut', 'walls', bin(corner)],
    ['builds nothing for one compartment', 'none', bin({ cols: 2, cells: [0, 0] })],
    ['builds nothing in cells that are too small', 'none', bin({ ...corner, thickness: 9 })],
    ['leaves slotted dividers to their own pieces', 'none', bin(corner, { style: 'slotted' })],
  ])('%s', (_title, expected, params) => {
    expect(dividerConstruction(params, ROOMY)).toBe(expected);
  });

  it('builds nothing in a custom shape', () => {
    const cellMask: CellMask = { cols: 2, rows: 2, cells: [1, 1, 1, 0] };
    expect(dividerConstruction(bin(corner, { width: 2, depth: 2, cellMask }), ROOMY)).toBe('none');
  });
});

describe('dividedInterior', () => {
  const halves = { cols: 2, cells: [0, 1] };

  it('holds the cavities of a bin that is cut, over the interior as built', () => {
    const { innerW, innerD, cavities } = dividedInterior(
      bin(halves, { overhang: { enabled: true, left: 0, right: 10, front: 0, back: 0 } })
    );
    const nominal = dividedInterior(bin(halves));
    expect(innerW).toBeCloseTo(nominal.innerW + 10, 9);
    expect(innerD).toBe(nominal.innerD);
    expect([...(cavities?.keys() ?? [])]).toEqual([0, 1]);
    expect(cavities?.get(1)?.br[0]).toBeCloseTo(innerW / 2, 9);
  });

  it.each<[string, BinParams]>([
    ['low dividers', bin({ ...halves, dividerHeight: 6 })],
    ['a collar over the dividers', bin(halves, { extraWallHeightMm: 5 })],
    ['a slotted bin', bin(halves, { style: 'slotted' })],
  ])('holds none for %s', (_title, params) => {
    expect(dividedInterior(params).cavities).toBeNull();
  });
});
