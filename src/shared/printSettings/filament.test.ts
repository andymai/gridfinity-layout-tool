import { describe, expect, it } from 'vitest';
import {
  estimateFilament,
  footCoreMm3,
  PLATE_SHELLS_MM,
  plateCoreShare,
  sideShellMm,
  standardFeetCoreMm3,
  wallCoreShare,
} from './filament';
import { GRIDFINITY_SPEC } from './gridfinityGeometry';
import { DEFAULT_PRINT_SETTINGS, PLA_DENSITY } from './printSettings';

const SIDE = sideShellMm(0.4);
const HEIGHT = GRIDFINITY_SPEC.BASE_HEIGHT;
const grams = (volumeMm3: number, coreMm3: number, infillPercent: number): number =>
  estimateFilament({ volumeMm3, coreMm3 }, { ...DEFAULT_PRINT_SETTINGS, infillPercent })
    .gramsFilament;

describe('estimateFilament', () => {
  it('leaves out what the infill leaves empty of the core', () => {
    const solid = (mm3: number): number => (mm3 / 1000) * PLA_DENSITY;
    expect(grams(50_000, 20_000, 100)).toBeCloseTo(solid(50_000), 1);
    expect(grams(50_000, 20_000, 25)).toBeCloseTo(solid(35_000), 1);
    expect(grams(50_000, 20_000, 0)).toBeCloseTo(solid(30_000), 1);
  });

  it('takes no core below nothing or above the volume, and no such infill', () => {
    expect(grams(50_000, -20_000, 15)).toBe(grams(50_000, 0, 15));
    expect(grams(50_000, 80_000, 15)).toBe(grams(50_000, 50_000, 15));
    expect(grams(50_000, 20_000, 130)).toBe(grams(50_000, 20_000, 100));
    expect(grams(50_000, 20_000, -5)).toBe(grams(50_000, 20_000, 0));
  });
});

it('gives a core only to what is thicker than its shells', () => {
  expect(plateCoreShare(PLATE_SHELLS_MM)).toBe(0);
  expect(plateCoreShare(PLATE_SHELLS_MM * 2)).toBeCloseTo(0.5);
  expect(wallCoreShare(SIDE * 2, SIDE)).toBe(0);
  expect(wallCoreShare(SIDE * 4, SIDE)).toBeCloseTo(0.5);
  expect(footCoreMm3(42, 4, HEIGHT, SIDE)).toBe(0);
  expect(footCoreMm3(42, 42, 1, SIDE)).toBe(0);
});

it('gives a part of a cell a foot of its own, narrower one', () => {
  const feet = (width: number, depth: number, gridUnitMmY?: number): number =>
    standardFeetCoreMm3({ width, depth, gridUnitMm: 42, gridUnitMmY }, SIDE);
  const foot = (w: number, d: number): number => footCoreMm3(w, d, HEIGHT, SIDE);
  expect(feet(2, 3)).toBeCloseTo(6 * foot(42, 42));
  expect(feet(1.5, 1)).toBeCloseTo(foot(42, 42) + foot(21, 42));
  expect(feet(1.5, 1.5, 30)).toBeCloseTo(foot(42, 30) + foot(21, 30) + foot(42, 15) + foot(21, 15));
});
