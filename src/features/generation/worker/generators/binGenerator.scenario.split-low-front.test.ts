// @vitest-environment node
/**
 * Wall keys on a bin with a low front. A key is built after the cut, so nothing
 * trims it: one that ignores the low front stands as a post in the opening, on a
 * piece that is still watertight and still one part.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_BIN_PARAMS, DEFAULT_SPLIT_CONNECTOR_CONFIG } from '@/shared/constants/bin';
import type { BinParams, LowFrontSide, SplitConnectorConfig } from '@/shared/types/bin';
import { lowFrontTopZ, resolveLowFront } from '@/shared/utils/lowFrontPlan';
import type { MeshData } from '../../bridge/types';
import { initBrepjs, getGenerateSplitPreview } from './__kernel-tests__/wasmInit';
import { boundingBox, meshTopologyStats } from './__kernel-tests__/meshAssertions';
import { deriveDimensions } from './pipeline/context';

beforeAll(async () => {
  await initBrepjs();
}, 30_000);

const WALL_KEYS: SplitConnectorConfig = {
  ...DEFAULT_SPLIT_CONNECTOR_CONFIG,
  enabled: true,
  wallConnector: 'key',
};

function bin(side: LowFrontSide): BinParams {
  return {
    ...DEFAULT_BIN_PARAMS,
    width: 2,
    depth: 2,
    height: 6,
    lowFront: { side, heightMm: 12, angleDeg: 45 },
  };
}

function split(params: BinParams, x: readonly number[], y: readonly number[]): readonly MeshData[] {
  return getGenerateSplitPreview()(params, x, y, WALL_KEYS).pieces.map((piece) => ({
    ...piece,
    edgeVertices: new Float32Array(0),
    triangleCount: piece.indices.length / 3,
  }));
}

/** Highest point of the mesh within `reach` of the low outer face. */
function topNearLowWall(mesh: MeshData, side: LowFrontSide, reach: number): number {
  const box = boundingBox(mesh.vertices);
  const axis = side === 'left' || side === 'right' ? 0 : 1;
  const [min, max] = axis === 0 ? [box.minX, box.maxX] : [box.minY, box.maxY];
  let top = -Infinity;
  for (let i = 0; i < mesh.vertices.length; i += 3) {
    const at = mesh.vertices[i + axis];
    const d = side === 'front' || side === 'left' ? at - min : max - at;
    if (d <= reach) top = Math.max(top, mesh.vertices[i + 2]);
  }
  return top;
}

describe('split bin: wall keys and a low front', () => {
  it.each(['front', 'back', 'left', 'right'] as const)(
    'no key stands above a low %s wall that the seam crosses',
    (side) => {
      const params = bin(side);
      const plan = resolveLowFront(params);
      if (!plan) throw new Error('expected a low front');
      const z0 = deriveDimensions(params, false).baseOffsetZ;
      const alongX = side === 'front' || side === 'back';
      const pieces = alongX ? split(params, [0], []) : split(params, [], [0]);
      expect(pieces).toHaveLength(2);
      for (const piece of pieces) {
        expect(topNearLowWall(piece, side, plan.ledgeMm * 0.7) - z0).toBeCloseTo(plan.sillZ, 1);
        expect(meshTopologyStats(piece).boundaryEdges).toBe(0);
      }
    }
  );

  it('keys under the slope stop below it', () => {
    const params = bin('front');
    const plan = resolveLowFront(params);
    if (!plan) throw new Error('expected a low front');
    const z0 = deriveDimensions(params, false).baseOffsetZ;
    const seamD = 20;
    const pieces = split(params, [], [seamD - plan.spanMm / 2]);
    expect(pieces).toHaveLength(2);
    // The front piece ends at the seam, so its tongue is the highest thing past it.
    const reach = seamD + 6;
    expect(topNearLowWall(pieces[0], 'front', reach) - z0).toBeLessThanOrEqual(
      lowFrontTopZ(plan, seamD) + 0.1
    );
  });

  it('keeps a front piece that holds only the low wall', () => {
    const params = bin('front');
    const plan = resolveLowFront(params);
    if (!plan) throw new Error('expected a low front');
    const pieces = split(params, [], [5 - plan.spanMm / 2]);
    expect(pieces).toHaveLength(2);
    const z0 = deriveDimensions(params, false).baseOffsetZ;
    expect(boundingBox(pieces[0].vertices).maxZ - z0).toBeCloseTo(plan.sillZ, 1);
  });
});
