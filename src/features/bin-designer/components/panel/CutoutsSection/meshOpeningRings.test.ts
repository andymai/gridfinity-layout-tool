// @vitest-environment node
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { Cutout } from '@/features/bin-designer/types';
import type { MeshAsset } from '@/shared/generation/meshAsset';
import {
  __clearMeshToolShapesForTests,
  loadMeshToolShapes,
} from '@/shared/generation/meshToolShapes';
import { squareFrustumAsset } from '@/test/meshFixtures';
import { meshCutDepth, meshOpeningRings } from './meshOpeningRings';

const widthOf = (rings: readonly (readonly { x: number }[])[] | undefined): number => {
  const xs = (rings ?? []).flatMap((ring) => ring.map((p) => p.x));
  return Math.max(...xs) - Math.min(...xs);
};

describe('meshOpeningRings', () => {
  // 10 mm across at the bottom, 20 mm across at the top, 10 mm tall.
  let flared: MeshAsset;
  beforeAll(async () => {
    flared = await squareFrustumAsset(10, 20, 10);
  });
  afterEach(() => __clearMeshToolShapesForTests());

  it('gives the silhouette until the tool is decoded', () => {
    expect(meshOpeningRings(flared, 4, 0)).toBe(flared.outlines);
  });

  it('opens a shallow cut where the tool crosses the surface', async () => {
    await loadMeshToolShapes([flared]);
    expect(widthOf(meshOpeningRings(flared, 4, 0))).toBeCloseTo(14 - 0.01, 2);
  });

  it('opens the silhouette where the cut reaches the fill height', async () => {
    await loadMeshToolShapes([flared]);
    expect(meshOpeningRings(flared, 9.5, 0)).toBe(flared.outlines);
  });

  it('gives the same rings again for the same cut, so their growth stays cached', async () => {
    await loadMeshToolShapes([flared]);
    expect(meshOpeningRings(flared, 4, 0.4)).toBe(meshOpeningRings(flared, 4, 0.4));
  });

  it('has nothing for an asset that is not here', () => {
    expect(meshOpeningRings(undefined, 4, 0)).toBeUndefined();
  });
});

describe('meshCutDepth', () => {
  const at = (cutDepth: number) => ({ cutDepth }) as Cutout;

  it('cuts into the base as well as the fill', () => {
    expect(meshCutDepth(at(7), { fillDepthMm: 3, baseMm: 5 })).toBe(7);
    expect(meshCutDepth(at(20), { fillDepthMm: 3, baseMm: 5 })).toBe(8);
    expect(meshCutDepth(at(-1), { fillDepthMm: 3, baseMm: 5 })).toBe(0);
  });
});
