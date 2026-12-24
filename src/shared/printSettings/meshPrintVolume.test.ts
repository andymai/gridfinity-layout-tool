import { describe, expect, it } from 'vitest';
import { estimateFilament, sideShellMm } from './filament';
import { estimatePrintJobs, measureMesh, printVolumeOf } from './meshPrintVolume';
import { DEFAULT_PRINT_SETTINGS } from './printSettings';

const PLA_G_PER_MM3 = 1.24 / 1000;
const SIDE = sideShellMm(0.4);

/** A 10 × 20 × 30 mm block, away from the origin. */
const BLOCK = {
  vertices: [0, 1, 2, 3, 4, 5, 6, 7].flatMap((i) => [
    5 + (i & 1 ? 10 : 0),
    7 + (i & 2 ? 20 : 0),
    -4 + (i & 4 ? 30 : 0),
  ]),
  indices: [
    ...[0, 2, 1, 1, 2, 3, 4, 5, 6, 5, 7, 6],
    ...[0, 1, 4, 1, 5, 4, 2, 6, 3, 3, 6, 7],
    ...[0, 4, 2, 2, 4, 6, 1, 3, 5, 3, 7, 5],
  ],
};

/**
 * Plates of 4 × 3 units from the app: grams if solid, mm² of surface, then grams
 * sliced at 15% and 40%, as the mean of OrcaSlicer (a P1S) and PrusaSlicer at 15%
 * and PrusaSlicer's at 40%, and OrcaSlicer's minutes.
 */
const PLATES = {
  plain: [19.2, 18757, 15.8, 17.6, 36],
  'with magnets': [45.2, 35120, 34.6, 39.4, 83],
  'with 20 mm of padding': [96.2, 46221, 53.4, 68.2, 90],
  'with a solid floor': [40.1, 50818, 35.1, 37.5, 60],
  'not lightweight, with magnets': [80.8, 53762, 60.8, 70, 104],
  eco: [12.8, 15934, 11.7, 12.7, 35],
} as const;

describe('measureMesh', () => {
  it('measures a block wherever it stands', () => {
    const { volumeMm3, areaMm2 } = measureMesh(BLOCK);
    expect(volumeMm3).toBeCloseTo(6000, 6);
    expect(areaMm2).toBeCloseTo(2200, 6);
  });

  it('measures the same of a mesh that is wound the other way', () => {
    const { indices } = BLOCK;
    expect(measureMesh({ ...BLOCK, indices: [...indices].reverse() }).volumeMm3).toBeCloseTo(6000);
  });
});

describe('printVolumeOf', () => {
  it.each(Object.entries(PLATES))('prices a plate as slicers do: %s', (_, plate) => {
    const [solidGrams, areaMm2, at15, at40, minutes] = plate;
    const volume = printVolumeOf({ volumeMm3: solidGrams / PLA_G_PER_MM3, areaMm2 }, SIDE);
    const print = (infillPercent: number) =>
      estimateFilament(volume, { ...DEFAULT_PRINT_SETTINGS, infillPercent });
    const off = (estimate: number, sliced: number): number => Math.abs(estimate / sliced - 1);
    expect(off(print(15).gramsFilament, at15)).toBeLessThan(0.1);
    expect(off(print(40).gramsFilament, at40)).toBeLessThan(0.1);
    expect(off(print(15).printTimeMinutes, minutes)).toBeLessThanOrEqual(0.25);
  });

  it('has no core in a sheet, and none in nothing', () => {
    const sheet = printVolumeOf({ volumeMm3: 1000, areaMm2: 5000 }, SIDE);
    expect(sheet.coreMm3).toBeLessThan(5);
    expect(printVolumeOf({ volumeMm3: 0, areaMm2: 0 }, SIDE).coreMm3).toBe(0);
  });
});

describe('estimatePrintJobs', () => {
  const block = { mesh: BLOCK, copies: 1 };

  it('adds up copies in one print, and heats the bed again for each print', () => {
    const [one, tower, apart] = [
      [[block]],
      [[{ mesh: BLOCK, copies: 3 }]],
      [[block], [block], [block]],
    ].map((jobs) => estimatePrintJobs(jobs, DEFAULT_PRINT_SETTINGS));
    expect(tower.gramsFilament).toBeCloseTo(3 * one.gramsFilament, 0);
    expect(apart.gramsFilament).toBeCloseTo(tower.gramsFilament, 0);
    expect(apart.printTimeMinutes).toBe(3 * one.printTimeMinutes);
    expect(apart.printTimeMinutes - tower.printTimeMinutes).toBeGreaterThan(25);
  });

  it('has nothing to say about nothing', () => {
    expect(estimatePrintJobs([], DEFAULT_PRINT_SETTINGS)).toEqual({
      printTimeMinutes: 0,
      gramsFilament: 0,
    });
  });
});
