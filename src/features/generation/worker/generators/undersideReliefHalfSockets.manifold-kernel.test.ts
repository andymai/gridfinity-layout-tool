// @vitest-environment node
import { describe, it, expect, beforeAll } from 'vitest';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import { GRIDFINITY_SPEC } from '@/shared/printSettings/gridfinityGeometry';
import type { MeshData } from '@/features/generation/bridge/types';
import { initManifoldKernel } from '@/features/generation/worker/generators/__kernel-tests__/kernelInit';
import {
  assertWatertight,
  boundingBox,
  isSolidThrough,
  verticalSolidSpans,
} from '@/features/generation/worker/generators/__kernel-tests__/meshAssertions';
import { generateBin } from '@/features/generation/worker/generators/binGenerator';
import { clearAllCaches } from '@/features/generation/worker/generators/shapeCache';

const TIMEOUT = 60_000;
const SOCKET_HEIGHT = GRIDFINITY_SPEC.SOCKET_HEIGHT;
const HALF_CELL_CENTER = 10.5;

beforeAll(async () => {
  await initManifoldKernel();
}, 30_000);

function underside(halfSockets: boolean, forExport: boolean, footWallThickness = 2): MeshData {
  clearAllCaches();
  return generateBin(
    {
      ...DEFAULT_BIN_PARAMS,
      width: 1,
      depth: 1,
      height: 3,
      base: {
        ...DEFAULT_BIN_PARAMS.base,
        lightweight: true,
        lightweightMode: 'underside',
        halfSockets,
        footWallThickness,
      },
    },
    undefined,
    forExport
  );
}

describe('Manifold draft: underside relief on half sockets', () => {
  it(
    'builds the draft preview',
    () => {
      expect(underside(true, false).triangleCount).toBeGreaterThan(0);
    },
    TIMEOUT
  );

  it.each([1.2, 2.7])(
    'keeps the preview hollow with a %s mm foot wall',
    (wall) => {
      const mesh = underside(false, false, wall);
      const { minZ } = boundingBox(mesh.vertices);
      const spans = verticalSolidSpans(mesh, 1.3, 1.3);
      expect(
        spans.some(([from, to]) => from < minZ + SOCKET_HEIGHT - 0.05 && to > minZ + 0.05)
      ).toBe(false);
      expect(isSolidThrough(mesh, 17.8 - wall + 0.15, 0.7, minZ, minZ + 0.05)).toBe(true);
      expect(isSolidThrough(mesh, 17.8 - wall - 0.15, 0.7, minZ, minZ + 0.05)).toBe(false);
    },
    TIMEOUT
  );

  it(
    'leaves no plus rib inside a half socket',
    () => {
      const mesh = underside(true, true);
      expect(mesh.triangleCount).toBeGreaterThan(0);
      assertWatertight(mesh, 'manifold-1x1-underside-half-sockets');
      const { minZ } = boundingBox(mesh.vertices);
      const top = minZ + SOCKET_HEIGHT - 0.2;
      const c = HALF_CELL_CENTER;
      expect(isSolidThrough(mesh, c + 0.4, c + 1.3, minZ + 0.2, top)).toBe(false);
      expect(isSolidThrough(mesh, c + 1.3, c + 0.4, minZ + 0.2, top)).toBe(false);
    },
    TIMEOUT
  );

  it(
    'keeps the plus rib in a full socket',
    () => {
      const mesh = underside(false, true);
      const { minZ } = boundingBox(mesh.vertices);
      expect(isSolidThrough(mesh, 0.4, 1.3, minZ, minZ + SOCKET_HEIGHT)).toBe(true);
      expect(isSolidThrough(mesh, 1.3, 0.4, minZ, minZ + SOCKET_HEIGHT)).toBe(true);
    },
    TIMEOUT
  );
});
