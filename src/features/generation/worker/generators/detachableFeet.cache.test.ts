// @vitest-environment node

import { describe, it, expect, beforeAll } from 'vitest';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import type { MeshData } from '@/features/generation/bridge/types';
import type { BinParams } from '@/shared/types/bin';
import { initBrepjs, getGenerateBin } from './__kernel-tests__/wasmInit';
import { buildParams } from './__kernel-tests__/scenarioTypes';
import { clearAllCaches, getAllShapeCacheStats } from './shapeCache';

const feetBin = (style: 'standard' | 'screw') =>
  buildParams({
    width: 2,
    depth: 1,
    height: 4,
    base: { ...DEFAULT_BIN_PARAMS.base, feet: 'detachable', style },
  });

function holedHits(): number {
  return getAllShapeCacheStats().find((s) => s.name === 'feet-holed-body')?.hits ?? 0;
}

function sameGeometry(a: MeshData, b: MeshData): boolean {
  const same = (x: ArrayLike<number>, y: ArrayLike<number>): boolean =>
    x.length === y.length && Array.from(x).every((v, i) => v === y[i]);
  return same(a.vertices, b.vertices) && same(a.indices, b.indices);
}

describe('detachable-feet holed body cache', () => {
  beforeAll(async () => {
    await initBrepjs();
  }, 120_000);

  it('reuses the holed body for identical params and rebuilds when a hole input changes', () => {
    const generateBin = getGenerateBin();

    clearAllCaches();
    const coldA = generateBin(feetBin('standard'), undefined, false);
    const hitsBefore = holedHits();
    const warmA = generateBin(feetBin('standard'), undefined, false);
    expect(holedHits()).toBe(hitsBefore + 1);
    expect(sameGeometry(warmA, coldA)).toBe(true);

    clearAllCaches();
    const coldB = generateBin(feetBin('screw'), undefined, false);
    expect(sameGeometry(coldB, coldA)).toBe(false);

    // A screw base adds through-bores to the floor; with the plain body's holed
    // entry cached, it must still get them.
    clearAllCaches();
    generateBin(feetBin('standard'), undefined, false);
    const warmB = generateBin(feetBin('screw'), undefined, false);
    expect(sameGeometry(warmB, coldB)).toBe(true);
  }, 300_000);

  // A feature sends the body through the boolean stage, which has a cache of its own.
  it.each([false, true])(
    'gives a bin with a scoop the holes of its own feet (export: %s)',
    (forExport) => {
      const generateBin = getGenerateBin();
      const build = (base: Partial<BinParams['base']>): MeshData =>
        generateBin(
          buildParams({
            width: 1,
            depth: 1,
            height: 3,
            scoop: { ...DEFAULT_BIN_PARAMS.scoop, enabled: true },
            base: { ...DEFAULT_BIN_PARAMS.base, ...base },
          }),
          undefined,
          forExport
        );
      const detachable = { feet: 'detachable', style: 'standard' } as const;
      const screwed = { feet: 'detachable', style: 'screw' } as const;

      clearAllCaches();
      const cold = build(detachable);
      clearAllCaches();
      const coldScrewed = build(screwed);

      clearAllCaches();
      build({ feet: 'integral' });
      expect(sameGeometry(build(detachable), cold)).toBe(true);
      expect(sameGeometry(build(screwed), coldScrewed)).toBe(true);
    },
    300_000
  );
});
