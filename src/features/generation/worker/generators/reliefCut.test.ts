// @vitest-environment node
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { box, isValid, measureVolume, mesh, unwrap } from 'brepjs';
import { reliefSolid, type ReliefSolid } from '@/shared/utils/reliefSolid';
import { planRelief } from '@/shared/utils/textureRelief';
import * as manifoldRuntime from '../manifoldRuntime';
import { initMeshEngine } from './__kernel-tests__/meshEngine';
import { meshVolume } from './__kernel-tests__/meshAssertions';
import { initBrepjs } from './__kernel-tests__/wasmInit';
import { taggedArrays } from './manifoldArrays';
import { carveMesh, carveSolid } from './reliefCut';
import { toIndexedMeshData } from './utils/mesh';

const BLOCK = [20, 20, 5] as const;

/** Bars that go 1 mm down into the top of the block. */
function cutter(): ReliefSolid {
  const outline = [
    [0, 0],
    [20, 0],
    [20, 20],
    [0, 20],
  ] as const;
  const plan = planRelief({ pattern: 'ribs', sizeMm: 3, outline, gapMm: 1.5, obstacles: [] });
  if (!plan) throw new Error('expected a plan');
  const relief = reliefSolid([{ plan, heights: { bottomZ: -1, padZ: -0.5, topZ: 1 } }]);
  return { ...relief, points: relief.points.map(([x, y, z]) => [x, 20 - y, 5 - z] as const) };
}

const volumeOf = (part: { positions: Float32Array; indices: Uint32Array }): number =>
  meshVolume({ vertices: part.positions, indices: part.indices } as Parameters<
    typeof meshVolume
  >[0]);

beforeAll(async () => {
  await initBrepjs();
  await initMeshEngine();
}, 60_000);

afterEach(() => {
  vi.restoreAllMocks();
});

describe('a relief that is cut from a part', () => {
  it('takes the same from the mesh as from the solid, and leaves the part whole', () => {
    const block = box(...BLOCK);
    const smooth = taggedArrays(toIndexedMeshData(mesh(block)));
    const carved = carveMesh(smooth, [cutter()]);
    const exact = carveSolid(block, [cutter()]);
    if (!carved) throw new Error('expected a mesh');
    const volume = unwrap(measureVolume(exact));
    expect(volume).toBeLessThan(2000 - 50);
    expect(volumeOf(carved)).toBeCloseTo(volume, 1);
    expect(isValid(exact)).toBe(true);
    expect(unwrap(measureVolume(block))).toBeCloseTo(2000);
    exact.delete();
    block.delete();
  });

  it('gives the part itself back when there is nothing to cut', () => {
    const block = box(...BLOCK);
    const smooth = taggedArrays(toIndexedMeshData(mesh(block)));
    expect(carveMesh(smooth, [])).toBe(smooth);
    expect(carveSolid(block, [])).toBe(block);
    block.delete();
  });

  it('is null without the mesh engine, so that a caller can go to the kernel', () => {
    vi.spyOn(manifoldRuntime, 'getLoadedManifoldModule').mockReturnValue(null);
    const block = box(...BLOCK);
    expect(carveMesh(taggedArrays(toIndexedMeshData(mesh(block))), [cutter()])).toBeNull();
    block.delete();
  });
});
