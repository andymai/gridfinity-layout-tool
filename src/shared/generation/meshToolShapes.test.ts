import { afterEach, describe, expect, it, vi } from 'vitest';
import { squareFrustumAsset } from '@/test/meshFixtures';
import { resolveMeshAsset } from './meshRefs';
import type * as MeshRefs from './meshRefs';
import {
  __clearMeshToolShapesForTests,
  holdMeshToolShapes,
  loadMeshToolShapes,
  MAX_UNHELD_SHAPES,
  meshToolShape,
  meshToolShapesRevision,
  subscribeMeshToolShapes,
} from './meshToolShapes';

vi.mock('./meshRefs', async (importOriginal) => {
  const actual = await importOriginal<typeof MeshRefs>();
  return { ...actual, resolveMeshAsset: vi.fn(actual.resolveMeshAsset) };
});

afterEach(() => __clearMeshToolShapesForTests());

describe('meshToolShapes', () => {
  it('has no tool for an entry it has not read', async () => {
    expect(meshToolShape(await squareFrustumAsset(10, 20, 10))).toBeUndefined();
    expect(meshToolShape(undefined)).toBeUndefined();
  });

  it('decodes an inline tool with its shoulder and height', async () => {
    const asset = await squareFrustumAsset(10, 20, 10);
    await loadMeshToolShapes([asset]);
    const tool = meshToolShape(asset);
    expect(tool?.sizeZ).toBe(10);
    expect(tool?.topShoulder).toBeCloseTo(10, 2);
    expect(tool?.indices).toHaveLength(36);
  });

  it('tells subscribers when a tool arrives', async () => {
    const asset = await squareFrustumAsset(10, 20, 10);
    const before = meshToolShapesRevision();
    let heard = 0;
    const stop = subscribeMeshToolShapes(() => heard++);
    await loadMeshToolShapes([asset]);
    stop();
    expect(heard).toBe(1);
    expect(meshToolShapesRevision()).toBe(before + 1);
  });

  it('reads an entry once when two loads ask for it together', async () => {
    const asset = await squareFrustumAsset(10, 20, 10);
    let heard = 0;
    const stop = subscribeMeshToolShapes(() => heard++);
    await Promise.all([loadMeshToolShapes([asset]), loadMeshToolShapes([asset, asset])]);
    stop();
    expect(heard).toBe(1);
  });

  it('leaves a tool it cannot decode missing', async () => {
    const asset = { ...(await squareFrustumAsset(10, 20, 10)), data: '%%%' };
    await loadMeshToolShapes([asset]);
    expect(meshToolShape(asset)).toBeUndefined();
  });

  it('keeps held tools and only the most recent unheld ones', async () => {
    const assets = await Promise.all(
      Array.from({ length: MAX_UNHELD_SHAPES + 2 }, (_, i) => squareFrustumAsset(10, 20, 10 + i))
    );
    const release = holdMeshToolShapes([assets[0]]);
    for (const asset of assets) await loadMeshToolShapes([asset]);
    expect(meshToolShape(assets[0])).toBeDefined();
    expect(meshToolShape(assets[1])).toBeUndefined();
    for (const asset of assets.slice(2)) expect(meshToolShape(asset)).toBeDefined();
    release();
    await Promise.resolve();
    expect(meshToolShape(assets[0])).toBeUndefined();
  });

  it('keeps a tool that the same tick holds again', async () => {
    const assets = await Promise.all(
      Array.from({ length: MAX_UNHELD_SHAPES + 1 }, (_, i) => squareFrustumAsset(10, 20, 10 + i))
    );
    const release = holdMeshToolShapes([assets[0]]);
    for (const asset of assets) await loadMeshToolShapes([asset]);
    release();
    const again = holdMeshToolShapes([assets[0]]);
    await Promise.resolve();
    expect(meshToolShape(assets[0])).toBeDefined();
    again();
  });

  it('reads again when asked during a read that found no file', async () => {
    const asset = await squareFrustumAsset(10, 20, 10);
    // The second ask lands once the first read is under way, as a file arrival does.
    vi.mocked(resolveMeshAsset).mockImplementationOnce(async () => {
      await Promise.resolve();
      void loadMeshToolShapes([asset]);
      return null;
    });
    await loadMeshToolShapes([asset]);
    expect(meshToolShape(asset)).toBeDefined();
  });
});
