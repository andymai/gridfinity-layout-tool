import { describe, expect, it } from 'vitest';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants';
import { DEFAULT_FLOOR_PATTERN_CONFIG } from '@/features/bin-designer/types/floor';
import type { BaseConfig, BinParams, Cutout } from '@/features/bin-designer/types';
import {
  DEFAULT_PRINT_SETTINGS,
  estimateMeshFilament,
  estimateStandardBinFilament,
} from '@/shared/printSettings';
import { estimatePrint } from './printEstimates';

/**
 * What slicers make of the STL that the app exports, with 0.2 mm layers, two
 * walls, five top and four bottom layers. Grams are the mean of OrcaSlicer 2.4
 * with Bambu's own profiles and PrusaSlicer 2.9, which are 3 to 8% apart. The
 * minutes are the mean of a P1S and an A1 at 15%, with the warm-up.
 */
interface Sliced {
  readonly name: string;
  readonly params: BinParams;
  /** At 15% and at 40% infill. */
  readonly grams: readonly [number, number];
  readonly minutes?: number;
}

const P = DEFAULT_BIN_PARAMS;
const bin = (
  width: number,
  depth: number,
  height: number,
  rest: Partial<BinParams> = {},
  base: Partial<BaseConfig> = {}
): BinParams => ({ ...P, width, depth, height, ...rest, base: { ...P.base, ...base } });
const grid = (cols: number, rows: number, rest: Partial<BinParams['compartments']> = {}) => ({
  compartments: {
    cols,
    rows,
    thickness: 1.2,
    cells: Array.from({ length: cols * rows }, (_, i) => i),
    ...rest,
  },
});
const pocket = (x: number, y: number, width: number, depth: number, cutDepth: number): Cutout => ({
  id: `${x}-${y}`,
  shape: 'rectangle',
  label: '',
  groupId: null,
  x,
  y,
  width,
  depth,
  cutDepth,
  rotation: 0,
  cornerRadius: 0,
});
const solid = (width: number, depth: number, height: number, cutouts: Cutout[] = []): BinParams =>
  bin(width, depth, height, { style: 'solid', cutouts }, { solid: true });
const manyPockets = Array.from({ length: 24 }, (_, i) =>
  pocket(6 + (i % 8) * 14, 8 + Math.floor(i / 8) * 24, 9, 18, 18)
);
const pegs = Array.from({ length: 8 }, (_, i): Cutout => ({
  ...pocket(12 + (i % 4) * 28, 15 + Math.floor(i / 4) * 40, 10, 10, 25),
  shape: 'circle',
}));
const round = { ...DEFAULT_FLOOR_PATTERN_CONFIG, enabled: true };
const wallPattern = { ...P.wallPattern, enabled: true };
const overhang = { left: 15, right: 15, front: 15, back: 15, feet: true };
const scooped = (style: BinParams['scoop']['style']): BinParams =>
  bin(3, 2, 6, { ...grid(3, 2), scoop: { ...P.scoop, enabled: true, style } });

const BINS: Record<string, Omit<Sliced, 'name'>> = {
  '1 x 1 x 3': { params: bin(1, 1, 3), grams: [10.6, 12.8], minutes: 31 },
  '2 x 2 x 6': { params: bin(2, 2, 6), grams: [42.8, 51.5], minutes: 78 },
  '5 x 4 x 3': { params: bin(5, 4, 3), grams: [142.2, 185.7], minutes: 231 },
  '1.5 x 1 x 4': { params: bin(1.5, 1, 4), grams: [16.8, 19.9], minutes: 42 },
  '0.5 x 2 x 4': { params: bin(0.5, 2, 4), grams: [14, 15.8], minutes: 38 },
  '2 x 1 x 12': { params: bin(2, 1, 12), grams: [40, 44.3], minutes: 91 },
  dividers: { params: bin(3, 2, 6, grid(3, 2)), grams: [73.9, 87], minutes: 123 },
  'thick dividers': {
    params: bin(3, 2, 6, grid(3, 2, { thickness: 2.4 })),
    grams: [84.2, 99.8],
    minutes: 147,
  },
  'raised floors': {
    params: bin(3, 2, 6, grid(3, 2, { floorRaises: [10, 10, 0, 0, 15, 0] })),
    grams: [82.5, 112.9],
  },
  'thin walls': { params: bin(3, 2, 6, { wallThickness: 0.8 }), grams: [54.1, 67.2], minutes: 99 },
  'thick walls': {
    params: bin(3, 2, 6, { wallThickness: 2.4 }),
    grams: [74.4, 91.2],
    minutes: 131,
  },
  'no lip': { params: bin(3, 2, 6, {}, { stackingLip: false }), grams: [55.6, 68.6], minutes: 96 },
  'half sockets': { params: bin(3, 2, 6, {}, { halfSockets: true }), grams: [61.4, 71.3] },
  magnets: { params: bin(3, 2, 6, {}, { style: 'magnet' }), grams: [60.9, 73.3], minutes: 108 },
  'magnets and screws': {
    params: bin(3, 2, 6, {}, { style: 'magnet_and_screw' }),
    grams: [61.7, 73.6],
    minutes: 115,
  },
  'a flat base': { params: bin(3, 2, 6, {}, { style: 'flat' }), grams: [43.3, 43.4], minutes: 70 },
  'a base that fits a lid': {
    params: bin(3, 2, 6, {}, { style: 'lid' }),
    grams: [58.9, 61.2],
    minutes: 98,
  },
  'only a base': { params: bin(3, 2, 6, {}, { tile: true }), grams: [35.8, 46], minutes: 62 },
  'open feet': { params: bin(3, 2, 6, {}, { lightweight: true }), grams: [47.9, 48], minutes: 88 },
  'feet that are hollow from below': {
    params: bin(3, 2, 6, {}, { lightweight: true, lightweightMode: 'underside' }),
    grams: [64, 66.5],
  },
  'a spacer': { params: bin(3, 2, 6, {}, { spacer: true }), grams: [34.2, 34.3], minutes: 69 },
  'detachable feet': { params: bin(3, 2, 6, {}, { feet: 'detachable' }), grams: [55, 57.3] },
  scoops: { params: scooped('curved'), grams: [77.1, 92.5], minutes: 132 },
  'straight scoops': { params: scooped('straight'), grams: [79.4, 98.5], minutes: 135 },
  'label tabs': {
    params: bin(3, 2, 6, { ...grid(3, 2), label: { ...P.label, enabled: true } }),
    grams: [79.9, 93],
    minutes: 138,
  },
  'solid, 3 x 2 x 4': { params: solid(3, 2, 4), grams: [87.3, 163.7], minutes: 152 },
  'solid, 2 x 2 x 2': { params: solid(2, 2, 2), grams: [37.1, 59.8], minutes: 67 },
  'solid with two pockets': {
    params: solid(3, 2, 4, [pocket(10, 10, 40, 60, 15), pocket(60, 10, 50, 60, 15)]),
    grams: [79.3, 129.6],
    minutes: 144,
  },
  'solid with 24 pockets': { params: solid(3, 2, 4, manyPockets), grams: [100.1, 149] },
  'solid with a pocket of two depths': {
    params: solid(3, 2, 4, [
      {
        ...pocket(10, 10, 100, 60, 4),
        split: { a: { x: -25, y: -40 }, b: { x: -25, y: 40 }, cutDepth: 18 },
      },
    ]),
    grams: [77, 125.8],
    minutes: 138,
  },
  // A solid bin is the same print with any wall.
  'solid with thick walls': {
    params: { ...solid(3, 2, 4), wallThickness: 2.4 },
    grams: [87.3, 163.7],
    minutes: 152,
  },
  'solid on a flat base': {
    params: bin(3, 2, 4, { style: 'solid' }, { solid: true, style: 'flat' }),
    grams: [86.9, 166.3],
    minutes: 145,
  },
  'a raised block': {
    params: bin(3, 2, 6, { raisedShapes: [pocket(20, 20, 40, 40, 20)] }),
    grams: [69.1, 90.9],
    minutes: 119,
  },
  'raised pegs': {
    params: bin(3, 2, 6, { raisedShapes: pegs }),
    grams: [73.9, 88.5],
    minutes: 131,
  },
  // Patterns take longer than the estimate: each hole has slow walls of its own.
  'a floor pattern': { params: bin(3, 2, 6, { floorPattern: round }), grams: [59.9, 65.8] },
  'a floor pattern of hexagons': {
    params: bin(3, 2, 6, { floorPattern: { ...round, pattern: 'honeycomb' } }),
    grams: [56.5, 62.2],
  },
  'a floor pattern between magnets': {
    params: bin(3, 2, 6, { floorPattern: round }, { style: 'magnet' }),
    grams: [61.1, 68.7],
  },
  'a floor pattern on a flat base with thick walls': {
    params: bin(3, 2, 6, { floorPattern: round, wallThickness: 2.4 }, { style: 'flat' }),
    grams: [57.4, 61.6],
  },
  'a wall pattern': { params: bin(3, 2, 6, { wallPattern }), grams: [48.4, 61.4] },
  'a wall pattern in thick walls': {
    params: bin(3, 2, 6, { wallThickness: 2.4, wallPattern }),
    grams: [62.9, 77.8],
  },
  'feet under an overhang': {
    params: bin(2, 2, 6, { overhang }),
    grams: [71.3, 85.4],
    minutes: 126,
  },
  'open feet, and full ones under an overhang': {
    params: bin(2, 2, 6, { overhang }, { lightweight: true }),
    grams: [63.4, 68.8],
    minutes: 119,
  },
  'a low block on a flat base': {
    params: bin(3, 2, 6, { raisedShapes: [pocket(10, 10, 100, 60, 1)] }, { style: 'flat' }),
    grams: [48.3, 49.2],
    minutes: 78,
  },
  'a low block on a thin floor': {
    params: bin(
      3,
      2,
      6,
      { wallThickness: 0.8, raisedShapes: [pocket(10, 10, 100, 60, 1)] },
      { style: 'flat' }
    ),
    grams: [38.4, 38.6],
    minutes: 71,
  },
  'a high block on a thin floor': {
    params: bin(
      3,
      2,
      6,
      { wallThickness: 0.8, raisedShapes: [pocket(10, 10, 100, 60, 10)] },
      { style: 'flat' }
    ),
    grams: [51.3, 66.9],
    minutes: 90,
  },
  'one raised floor on a flat base': {
    params: bin(3, 2, 6, grid(3, 2, { floorRaises: [5, 0, 0, 0, 0, 0] }), { style: 'flat' }),
    grams: [61.8, 64.1],
    minutes: 98,
  },
  'scoops on a flat base': {
    params: { ...scooped('curved'), base: { ...P.base, style: 'flat' } },
    grams: [64, 66.3],
    minutes: 104,
  },
  // Too wide for a 256 mm bed: the sum of their pieces, as the app cuts them.
  '8 x 4 x 6 in 2 pieces': {
    params: bin(8, 4, 6, grid(3, 2, { cells: [0, 1, 2, 0, 3, 4] })),
    grams: [277.9, 347.2],
    minutes: 446,
  },
  '9 x 3 x 6 in 2 pieces': { params: bin(9, 3, 6), grams: [222.2, 280.4], minutes: 364 },
  '7 x 7 x 8 in 4 pieces': { params: bin(7, 7, 8), grams: [391.4, 496], minutes: 699 },
  '8 x 2 x 3, solid, in 2 pieces': {
    params: solid(8, 2, 3),
    grams: [186.9, 335.2],
    minutes: 323,
  },
};
const SLICED: readonly Sliced[] = Object.entries(BINS).map(([name, bin]) => ({ name, ...bin }));

/** The two slicers are up to 8% apart. */
const MAX_WEIGHT_OFF = 0.1;
const MAX_TIME_OFF = 0.25;
const off = (estimate: number, sliced: number): number => Math.abs(estimate / sliced - 1);
const at = (infillPercent: number) => ({ ...DEFAULT_PRINT_SETTINGS, infillPercent });

describe('estimatePrint against slicers', () => {
  it.each(SLICED)('weighs $name to within a tenth', ({ params, grams: [grams15, grams40] }) => {
    expect(off(estimatePrint(params, at(15)).gramsFilament, grams15)).toBeLessThan(MAX_WEIGHT_OFF);
    expect(off(estimatePrint(params, at(40)).gramsFilament, grams40)).toBeLessThan(MAX_WEIGHT_OFF);
  });

  const timed = SLICED.filter(({ minutes }) => minutes !== undefined);
  it.each(timed)('times $name to within a quarter', ({ params, minutes = 0 }) => {
    expect(off(estimatePrint(params).printTimeMinutes, minutes)).toBeLessThan(MAX_TIME_OFF);
  });

  it.each([0.95, 2.4])('weighs a solid bin with no fill left as a hollow one, %f mm', (wall) => {
    const everywhere = [0, 1, 2, 3].map((i) => ({ ...pocket(0, 0, 200, 200, 60), id: `all-${i}` }));
    const grams = (params: BinParams): number =>
      estimatePrint({ ...params, wallThickness: wall }, at(15)).gramsFilament;
    expect(grams(solid(3, 2, 4, everywhere))).toBeCloseTo(grams(bin(3, 2, 4)), 1);
  });

  it('takes holes in dividers from the core of the dividers, not from that of the walls', () => {
    const sides = { left: false, right: false, front: false, back: false };
    const open = { ...wallPattern, sides, dividers: true };
    const saved = (wall: number, infill: number): number => {
      const divided = bin(4, 4, 8, { ...grid(4, 4), wallThickness: wall });
      const grams = (params: BinParams): number => estimatePrint(params, at(infill)).gramsFilament;
      return grams(divided) - grams({ ...divided, wallPattern: open });
    };
    expect(saved(2.4, 100)).toBeGreaterThan(20);
    expect(saved(2.4, 15)).toBeCloseTo(saved(2.4, 100), 0);
  });

  it('counts the wider lines of a wider nozzle', () => {
    const grams = (nozzleSizeMm: number): number =>
      estimatePrint(solid(3, 2, 4), { ...at(15), nozzleSizeMm }).gramsFilament;
    expect(grams(0.8) / grams(0.4)).toBeGreaterThan(1.1);
    expect(grams(0.8) / grams(0.4)).toBeLessThan(1.2);
  });

  it('takes a bin as all plastic at 100% infill', () => {
    const { volumeMm3, gramsFilament } = estimatePrint(solid(3, 2, 4), at(100));
    expect(gramsFilament).toBeCloseTo(volumeMm3 * 1.24e-3, 0);
  });
});

describe('the estimates that only know a size', () => {
  it.each([
    [[1, 1, 3], 10.6, 12.8],
    [[2, 2, 6], 42.8, 51.5],
    [[5, 4, 3], 142.2, 185.7],
    [[1.5, 1, 4], 16.8, 19.9],
  ] as const)('weigh a bin of %j as a slicer does', ([w, d, h], grams15, grams40) => {
    expect(off(estimateStandardBinFilament(w, d, h, at(15)).gramsFilament, grams15)).toBeLessThan(
      MAX_WEIGHT_OFF
    );
    expect(off(estimateStandardBinFilament(w, d, h, at(40)).gramsFilament, grams40)).toBeLessThan(
      MAX_WEIGHT_OFF
    );
  });

  it('weigh the mesh of an imported bin the same way', () => {
    const size = { width: 2, depth: 2, height: 6, gridUnitMm: 42, heightUnitMm: 7 };
    expect(off(estimateMeshFilament(59_741, size, at(15)).gramsFilament, 42.8)).toBeLessThan(
      MAX_WEIGHT_OFF
    );
    // The same bin with open feet is all shell, and so is any other thin model.
    const open = { ...size, width: 3 };
    expect(off(estimateMeshFilament(40_000, open, at(15)).gramsFilament, 47.9)).toBeLessThan(
      MAX_WEIGHT_OFF
    );
  });
});
