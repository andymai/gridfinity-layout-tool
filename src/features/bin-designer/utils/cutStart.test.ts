import { describe, expect, it } from 'vitest';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants/defaults';
import type { CompartmentConfig } from '@/features/bin-designer/types';
import { cutStart } from './cutStart';

const bin = ({
  width = 1,
  depth = 1,
  cols = 1,
  rows = 1,
  cells = Array.from({ length: cols * rows }, (_, i) => i),
  dividerOverrides,
}: { width?: number; depth?: number } & Partial<CompartmentConfig>) => ({
  ...DEFAULT_BIN_PARAMS,
  width,
  depth,
  compartments: { ...DEFAULT_BIN_PARAMS.compartments, cols, rows, cells, dividerOverrides },
});
const shifted = (offsetStart: number, offsetEnd = offsetStart) => [
  { compartmentA: 0, compartmentB: 1, offsetStart, offsetEnd },
];

describe('cutStart', () => {
  it('goes through the middle foot of an odd number of units', () => {
    expect(cutStart(bin({ width: 3, depth: 1 }))).toEqual({ x: 63, y: 21 });
  });

  it('goes through a foot beside the middle of an even number, and keeps the larger part', () => {
    expect(cutStart(bin({ width: 2, depth: 2 }))).toEqual({ x: 63, y: 21 });
  });

  it('goes through a half foot and not the gap between two', () => {
    const { base } = DEFAULT_BIN_PARAMS;
    expect(cutStart({ ...bin({}), base: { ...base, halfSockets: true } })).toEqual({
      x: 31.5,
      y: 10.5,
    });
    const wide = { ...bin({ width: 2 }), base: { ...base, footLatticeX: 'half' as const } };
    expect(cutStart(wide).x).toBe(42);
  });

  it('goes through a half foot that is there and not the cut-off half beside it', () => {
    const cells = Array.from({ length: 12 }, (_, i): 0 | 1 => (i % 6 < 3 ? 1 : 0));
    const { x } = cutStart({ ...bin({ width: 3 }), cellMask: { cols: 6, rows: 2, cells } });
    expect(x).toBe(52.5);
  });

  it('goes through the whole foot after a half one', () => {
    const { x } = cutStart({ ...bin({ width: 1.5 }), fractionalEdgeX: 'start' });
    expect(x).toBe(42);
  });

  it('goes through the pockets when a divider runs over every foot', () => {
    const { x, y } = cutStart(bin({ width: 1, depth: 2, cols: 2, rows: 4 }));
    expect([10.5, 31.5]).toContain(x);
    expect([31.5, 52.5]).toContain(y);
  });

  it('keeps clear of a divider that was moved onto a foot', () => {
    const { y } = cutStart(bin({ depth: 2, rows: 2, dividerOverrides: shifted(-21) }));
    expect(y).toBe(63);
  });

  it('keeps clear of everything that an angled divider crosses', () => {
    const { x } = cutStart(bin({ width: 1, cols: 2, dividerOverrides: shifted(-9, 5) }));
    expect(x).toBeCloseTo(34);
  });

  it('keeps clear of a divider that leans over a foot', () => {
    const lean = (rakeDeg: number) => [
      { compartmentA: 0, compartmentB: 1, offsetStart: 0, offsetEnd: 0, rakeDeg },
    ];
    const tall = { ...bin({ depth: 2, rows: 2, dividerOverrides: lean(-30) }), height: 8 };
    expect(cutStart(tall).y).toBe(63);
    expect(
      cutStart({ ...tall, ...bin({ depth: 2, rows: 2, dividerOverrides: lean(30) }), height: 8 }).y
    ).toBe(21);
  });

  it('keeps clear of the short wall that joins two moved dividers', () => {
    const moved = (compartmentA: number, compartmentB: number, mm: number) => ({
      compartmentA,
      compartmentB,
      offsetStart: mm,
      offsetEnd: mm,
    });
    const cells = [0, 0, 1, 2];
    const beside = moved(1, 2, 10);
    const { x } = cutStart(bin({ cols: 2, rows: 2, cells, dividerOverrides: [beside] }));
    expect(x).toBe(21);
    const dividerOverrides = [beside, moved(0, 1, -6), moved(0, 2, 6)];
    const joined = cutStart(bin({ cols: 2, rows: 2, cells, dividerOverrides }));
    expect(Math.abs((joined.x ?? 0) - 21)).toBeGreaterThan(3);
  });

  it('keeps clear of a divider that an overhang moves onto a foot', () => {
    const overhang = { left: 0, right: 42, front: 0, back: 0 };
    expect(cutStart({ ...bin({ width: 2, cols: 2 }), overhang }).x).toBe(21);
    expect(cutStart({ ...bin({ width: 2, cols: 2 }), overhang: { ...overhang, left: 42 } }).x).toBe(
      63
    );
  });

  it('keeps clear of a divider that leans with a slanted bin', () => {
    const slanted = (angleDeg: number, side: 'left' | 'right') =>
      cutStart({ ...bin({ width: 3, cols: 3 }), height: 9, slant: { angleDeg, side } }).x;
    expect(slanted(10, 'right')).toBe(63);
    expect(slanted(30, 'right')).toBe(21);
    expect(slanted(30, 'left')).toBe(105);
  });

  it('goes through the foot where merged compartments leave no divider', () => {
    expect(cutStart(bin({ width: 1, cols: 2, cells: [0, 0] })).x).toBe(21);
  });

  it('goes through a pocket and not along a divider when every pocket is narrow', () => {
    const { x } = cutStart({ ...bin({ width: 1, cols: 6 }), gridUnitMm: 36 });
    expect(x).toBe(21);
  });

  it('takes the pocket nearest the middle in a bin smaller than one unit', () => {
    expect(cutStart(bin({ width: 0.5 })).x).toBe(10.5);
  });
});
