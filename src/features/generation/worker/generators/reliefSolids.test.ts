// @vitest-environment node
import { beforeAll, describe, expect, it } from 'vitest';
import { getFaceOrigins, getFaces, isValid, measureVolume, unwrap } from 'brepjs';
import type { Shape3D } from 'brepjs';
import { reliefSolid } from '@/shared/utils/reliefSolid';
import { planRelief, type ReliefSpec } from '@/shared/utils/textureRelief';
import { getLoadedManifoldModule } from '../manifoldRuntime';
import { initMeshEngine } from './__kernel-tests__/meshEngine';
import { initBrepjs } from './__kernel-tests__/wasmInit';
import { FeatureTag } from './featureTags';
import { reliefKernelSolids, reliefManifold } from './reliefSolids';

const HEIGHTS = { bottomZ: 0, padZ: 0.2, topZ: 1 };
const rect = (x0: number, y0: number, x1: number, y1: number): ReliefSpec['outline'] => [
  [x0, y0],
  [x1, y0],
  [x1, y1],
  [x0, y1],
];

/** Two separate fields of diamonds, with a smooth strip between them. */
function relief(over: Partial<ReliefSpec> = {}) {
  const plan = planRelief({
    pattern: 'diamond',
    sizeMm: 3,
    outline: rect(-20, -10, 20, 10),
    gapMm: 1.5,
    obstacles: [{ kind: 'rect', x0: -2, x1: 2, y0: -10, y1: 10 }],
    ...over,
  });
  if (!plan) throw new Error('expected a plan');
  return reliefSolid([{ plan, heights: HEIGHTS }]);
}

beforeAll(async () => {
  await initBrepjs();
  await initMeshEngine();
}, 60_000);

describe('a planned relief as solids', () => {
  it.each<[string, Partial<ReliefSpec>]>([
    ['a zigzag border', {}],
    ['straight edges', { straightEdges: true }],
    ['straight ribs', { pattern: 'ribs', straightEdges: true }],
  ])('has the same volume in both kernels, and one solid for each part: %s', (_name, over) => {
    const solid = relief(over);
    const module = getLoadedManifoldModule();
    if (!module) throw new Error('expected the mesh engine');
    const mesh = reliefManifold(module, solid);
    const made: Shape3D[] = [];
    const parts = reliefKernelSolids(solid, (part) => made.push(part));
    expect(parts).toHaveLength(2);
    expect(made).toEqual(parts);
    expect(mesh.decompose()).toHaveLength(2);
    expect(parts.every((part) => isValid(part))).toBe(true);
    const volume = parts.reduce((sum, part) => sum + unwrap(measureVolume(part)), 0);
    expect(volume).toBeGreaterThan(0);
    expect(volume / mesh.volume()).toBeCloseTo(1, 4);
    for (const part of parts) {
      const tags = [...(getFaceOrigins(part)?.values() ?? [])];
      expect(tags).toHaveLength(getFaces(part).length);
      expect(new Set(tags)).toEqual(new Set([FeatureTag.UNKNOWN]));
    }
    mesh.delete();
    for (const part of made) part.delete();
  });
});
