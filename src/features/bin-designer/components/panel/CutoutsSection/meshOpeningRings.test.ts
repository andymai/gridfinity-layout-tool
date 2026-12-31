// @vitest-environment node
import { readFileSync } from 'fs';
import { join } from 'path';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { Manifold, ManifoldToplevel } from 'manifold-3d';
import type { Cutout } from '@/features/bin-designer/types';
import { buildInstanceTool } from '@/features/generation/worker/generators/meshImprintTools';
import type { MeshAsset } from '@/shared/generation/meshAsset';
import { minTopShoulder, OPENING_PROBE_MM } from '@/shared/generation/meshSection';
import {
  __clearMeshToolShapesForTests,
  loadMeshToolShapes,
} from '@/shared/generation/meshToolShapes';
import { squareFrustum, squareFrustumAsset } from '@/test/meshFixtures';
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

  it('gives the silhouette, still owed its clearance, until the tool is decoded', () => {
    expect(meshOpeningRings(flared, 4, 0.5)).toEqual({
      rings: flared.outlines,
      pad: 0.5,
      sliced: false,
    });
  });

  it('opens a shallow cut where the tool crosses the surface', async () => {
    await loadMeshToolShapes([flared]);
    const opening = meshOpeningRings(flared, 4, 0);
    expect(opening?.sliced).toBe(true);
    expect(widthOf(opening?.rings)).toBeCloseTo(14 - 0.01, 2);
  });

  it('carries the clearance in the section, as the worker grows the tool', async () => {
    await loadMeshToolShapes([flared]);
    const opening = meshOpeningRings(flared, 4, 3);
    expect(opening?.pad).toBe(0);
    expect(widthOf(opening?.rings)).toBeCloseTo(14 - 0.01 + 3 * (3 / Math.SQRT2), 2);
  });

  it('opens the silhouette where the cut reaches the fill height', async () => {
    await loadMeshToolShapes([flared]);
    expect(meshOpeningRings(flared, 9.5, 0)?.rings).toBe(flared.outlines);
  });

  it('gives the same rings again for the same cut, so their growth stays cached', async () => {
    await loadMeshToolShapes([flared]);
    expect(meshOpeningRings(flared, 4, 0.4)?.rings).toBe(meshOpeningRings(flared, 4, 0.4)?.rings);
  });

  it('has nothing for an asset that is not here', () => {
    expect(meshOpeningRings(undefined, 4, 0)).toBeUndefined();
  });
});

describe('meshOpeningRings against the worker', () => {
  let module: ManifoldToplevel;
  let flared: MeshAsset;
  beforeAll(async () => {
    const ManifoldModule = (await import('manifold-3d')).default;
    const wasmBinary = readFileSync(join(process.cwd(), 'node_modules/manifold-3d/manifold.wasm'));
    module = await ManifoldModule({ wasmBinary } as unknown as { locateFile: () => string });
    module.setup();
    flared = await squareFrustumAsset(10, 20, 10);
  }, 60_000);
  afterEach(() => __clearMeshToolShapesForTests());

  /** Width of the worker's pocket where it meets the fill top. */
  function workerOpening(cutDepth: number, clearance: number): number {
    const { positions, indices } = squareFrustum(10, 20, 10);
    const mesh = new module.Mesh({ numProp: 3, vertProperties: positions, triVerts: indices });
    mesh.merge();
    const manifold = new module.Manifold(mesh);
    const solidTopZ = 20;
    const cutout = { x: 0, y: 0, width: 20, depth: 20, rotation: 0, cutDepth, clearance } as Cutout;
    const prepared = {
      manifold,
      topShoulder: minTopShoulder(positions, indices),
      dilations: new Map<string, Manifold>(),
      sweeps: new Map<string, Manifold>(),
    };
    try {
      const tool = buildInstanceTool(module, prepared, flared, cutout, {
        originX: 0,
        originY: 0,
        solidTopZ,
        innerW: 100,
        innerD: 100,
        wallThickness: 1,
        breachTopZ: 30,
      });
      const section = tool?.slice(solidTopZ - OPENING_PROBE_MM);
      const box = section?.bounds();
      section?.delete();
      tool?.delete();
      return box ? box.max[0] - box.min[0] : 0;
    } finally {
      for (const shape of prepared.dilations.values()) shape.delete();
      for (const shape of prepared.sweeps.values()) shape.delete();
      manifold.delete();
    }
  }

  it.each([
    [4, 3],
    [4, 0.5],
    [2, 1],
  ])('opens as wide as the worker cuts at a %d mm cut with %d mm clearance', async (cut, c) => {
    await loadMeshToolShapes([flared]);
    const opening = meshOpeningRings(flared, cut, c);
    expect(opening?.pad).toBe(0);
    expect(widthOf(opening?.rings)).toBeCloseTo(workerOpening(cut, c), 1);
  });
});

describe('meshCutDepth', () => {
  const at = (cutDepth: number) => ({ cutDepth }) as Cutout;

  it('cuts as far down as the solid under the fill top reaches', () => {
    // A shelled base counts nothing toward a floor, but the worker cuts through it.
    const frame = { fillDepthMm: 3, baseMm: 0, solidTopMm: 8, seatMm: 0 };
    expect(meshCutDepth(at(7), frame)).toBe(7);
    expect(meshCutDepth(at(20), frame)).toBe(8);
    expect(meshCutDepth(at(-1), frame)).toBe(0);
  });
});
