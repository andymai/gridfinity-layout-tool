// @vitest-environment node
import { describe, it, expect, beforeAll } from 'vitest';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import { loadTestFonts } from '@/test/loadTestFonts';
import { initBrepjs, getGenerateBin } from './__kernel-tests__/wasmInit';
import { buildParams } from './__kernel-tests__/scenarioTypes';
import { clearAllCaches, resetAllShapeCacheStats, getAllShapeCacheStats } from './shapeCache';

const binBodyStats = (): { hits: number; misses: number } => {
  const s = getAllShapeCacheStats().find((c) => c.name === 'bin-body');
  return { hits: s?.hits ?? 0, misses: s?.misses ?? 0 };
};

describe('post-boolean body resume cache (#2333)', () => {
  beforeAll(async () => {
    await initBrepjs();
    await loadTestFonts();
  }, 30_000);

  it('skips the boolean on an identical re-generation and keeps geometry identical', () => {
    const generateBin = getGenerateBin();
    // Label-bracket tabs are additive fuse targets, so the boolean stage runs.
    const params = buildParams({
      label: { ...DEFAULT_BIN_PARAMS.label, enabled: true, support: 'bracket', alignment: 'left' },
    });

    clearAllCaches();
    resetAllShapeCacheStats();

    const first = generateBin(params, undefined, false);
    expect(binBodyStats()).toEqual({ hits: 0, misses: 1 }); // cold: boolean ran, body cached

    const second = generateBin(params, undefined, false);
    expect(binBodyStats().hits).toBe(1); // boolean stage skipped via resume cache
    // Identical inputs ⇒ identical output.
    expect(second.triangleCount).toBe(first.triangleCount);
    expect(second.vertices.length).toBe(first.vertices.length);
  }, 60_000);

  it('engraves the labels of this bin, not those of one whose texts read the same in a row', () => {
    const generateBin = getGenerateBin();
    const labelled = (compartmentTexts: string[]) =>
      buildParams({
        label: { ...DEFAULT_BIN_PARAMS.label, enabled: true },
        compartments: {
          ...DEFAULT_BIN_PARAMS.compartments,
          cols: 2,
          cells: [0, 1],
          compartmentTexts,
        },
      });

    clearAllCaches();
    const cold = generateBin(labelled(['M3', 'M4,M5']), undefined, true);
    clearAllCaches();
    generateBin(labelled(['M3,M4', 'M5']), undefined, true);
    const warm = generateBin(labelled(['M3', 'M4,M5']), undefined, true);
    expect(warm.vertices).toEqual(cold.vertices);
  }, 60_000);

  it('shares one body between preview and export, matching a cold export', () => {
    const generateBin = getGenerateBin();
    const params = buildParams({
      label: { ...DEFAULT_BIN_PARAMS.label, enabled: true, support: 'bracket', alignment: 'left' },
    });

    clearAllCaches();
    const coldExport = generateBin(params, undefined, true);

    clearAllCaches();
    resetAllShapeCacheStats();
    generateBin(params, undefined, false);
    const resumedExport = generateBin(params, undefined, true);

    expect(binBodyStats()).toEqual({ hits: 1, misses: 1 });
    expect(resumedExport.vertices).toEqual(coldExport.vertices);
    expect(resumedExport.normals).toEqual(coldExport.normals);
    expect(resumedExport.indices).toEqual(coldExport.indices);
    expect(resumedExport.faceGroups).toEqual(coldExport.faceGroups);
  }, 60_000);

  // Stamp wall patterns DO resume now — they report a per-wall identity that
  // rides in `featuresKey`. See `binBodyResumeCache.test.ts`. The wrapped-lattice
  // (kumiko) pipeline reports no such identity, so it stays opted out; without
  // that a lattice change would resume a stale body.
  it('disables the resume cache for kumiko wrapped-lattice bins (featuresKey null)', () => {
    const generateBin = getGenerateBin();
    const params = buildParams({
      wallPattern: { ...DEFAULT_BIN_PARAMS.wallPattern, enabled: true, pattern: 'asanoha' },
    });

    clearAllCaches();
    resetAllShapeCacheStats();

    generateBin(params, undefined, false);
    generateBin(params, undefined, false);
    // No bin-body cache activity at all — the resume path never engages.
    expect(binBodyStats()).toEqual({ hits: 0, misses: 0 });
  }, 60_000);
});
