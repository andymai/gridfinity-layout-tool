// @vitest-environment node
import { describe, it, expect, beforeAll, beforeEach } from 'vitest';
import { measureVolume, unwrap } from 'brepjs';
import type { BinParams } from '@/shared/types/bin';
import type { MeshData } from '@/features/generation/bridge/types';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants/defaults';
import { timeBudget } from '@/test/timeBudget';
import { clearAllCaches, getLastSolid } from '@/features/generation/worker/generators/shapeCache';
import {
  initBrepjs,
  getGenerateBin,
} from '@/features/generation/worker/generators/__kernel-tests__/wasmInit';

function floorPatterned(units: number): BinParams {
  return {
    ...DEFAULT_BIN_PARAMS,
    width: units,
    depth: units,
    floorPattern: { enabled: true, pattern: 'round', scale: 0.5 },
  };
}

function genus(mesh: MeshData): number {
  const key = (i: number): string =>
    `${Math.round(mesh.vertices[i * 3] * 1e4)},${Math.round(mesh.vertices[i * 3 + 1] * 1e4)},${Math.round(mesh.vertices[i * 3 + 2] * 1e4)}`;
  const vertices = new Set<string>();
  const edges = new Set<string>();
  let faces = 0;
  for (let t = 0; t < mesh.indices.length; t += 3) {
    const k = [key(mesh.indices[t]), key(mesh.indices[t + 1]), key(mesh.indices[t + 2])];
    if (k[0] === k[1] || k[1] === k[2] || k[2] === k[0]) continue;
    faces++;
    for (let i = 0; i < 3; i++) {
      vertices.add(k[i]);
      const a = k[i];
      const b = k[(i + 1) % 3];
      edges.add(a < b ? `${a}|${b}` : `${b}|${a}`);
    }
  }
  return (2 - (vertices.size - edges.size + faces)) / 2;
}

describe('floor pattern: exact model build time', () => {
  beforeAll(async () => {
    await initBrepjs();
  }, 120_000);

  beforeEach(() => {
    clearAllCaches();
  });

  it(
    'builds a 5 x 5 bin with the default floor pattern in under 30 s',
    () => {
      const start = performance.now();
      const mesh = getGenerateBin()(floorPatterned(5));
      const elapsed = performance.now() - start;
      expect(mesh.triangleCount).toBeGreaterThan(0);
      expect(mesh.vertices.every((v) => Number.isFinite(v))).toBe(true);
      expect(elapsed).toBeLessThan(timeBudget(30_000));
    },
    timeBudget(300_000)
  );

  it.each([
    { units: 2, volume: 36885.119, holes: 268 },
    { units: 3, volume: 76991.566, holes: 603 },
  ])(
    'keeps the volume and the holes of a $units x $units bin',
    ({ units, volume, holes }) => {
      const mesh = getGenerateBin()(floorPatterned(units), undefined, true);
      const solid = getLastSolid();
      expect(solid).not.toBeNull();
      if (!solid) return;
      expect(unwrap(measureVolume(solid))).toBeCloseTo(volume, 1);
      expect(genus(mesh)).toBe(holes);
    },
    timeBudget(300_000)
  );
});
