// @vitest-environment node
/**
 * The preview socket, meshed one foot per kind, against the mesh of the fused
 * socket it replaces. Bounding boxes and triangle counts cannot tell a misplaced
 * hole or a foot of the wrong size apart, so the vertices are compared too.
 */
import { describe, it, expect, beforeAll, beforeEach } from 'vitest';
import { mesh } from 'brepjs';
import { initBrepjs, getGenerateBin } from './__kernel-tests__/wasmInit';
import { buildParams } from './__kernel-tests__/scenarioTypes';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import type { BinParams } from '@/shared/types/bin';
import type { CellMask } from '@/shared/utils/cellMask';
import type { MeshData } from '../../bridge/types';
import { createInitialContext } from './pipeline/context';
import { collectOrigins } from './pipeline/collectOrigins';
import { FeatureTag } from './featureTags';
import { computeTessellationTolerances } from './utils/tolerances';
import { toIndexedMeshData } from './utils/mesh';
import { clearAllCaches, getAllShapeCacheStats } from './shapeCache';
import {
  baseSocketSpecFor,
  buildBaseSocketFromSpec,
  buildSocketPreviewMesh,
  planSocketFootKinds,
} from './socketPreviewMesh';

beforeAll(async () => {
  await initBrepjs();
}, 60_000);

beforeEach(() => {
  clearAllCaches();
});

function base(overrides: Partial<BinParams['base']>): BinParams['base'] {
  return { ...DEFAULT_BIN_PARAMS.base, stackingLip: true, ...overrides };
}

/** 3x3 in half cells, with the top-right 1x1 unit empty. */
const L_MASK: CellMask = {
  cols: 6,
  rows: 6,
  cells: [
    ...[1, 1, 1, 1, 1, 1],
    ...[1, 1, 1, 1, 1, 1],
    ...[1, 1, 1, 1, 1, 1],
    ...[1, 1, 1, 1, 1, 1],
    ...[1, 1, 1, 1, 0, 0],
    ...[1, 1, 1, 1, 0, 0],
  ] as (0 | 1)[],
};

/**
 * 3x3 in half cells with one quarter of the center cell empty: the center foot
 * splits into three quarter feet while the plate cells around it keep holes.
 */
const QUARTER_MASK: CellMask = {
  cols: 6,
  rows: 6,
  cells: [
    ...[1, 1, 1, 1, 1, 1],
    ...[1, 1, 1, 1, 1, 1],
    ...[1, 1, 0, 1, 1, 1],
    ...[1, 1, 1, 1, 1, 1],
    ...[1, 1, 1, 1, 1, 1],
    ...[1, 1, 1, 1, 1, 1],
  ] as (0 | 1)[],
};

const BINS: ReadonlyArray<{ name: string; params: BinParams }> = [
  { name: '2x2 standard', params: buildParams({ width: 2, depth: 2, base: base({}) }) },
  {
    name: '3x3 magnet',
    params: buildParams({ width: 3, depth: 3, base: base({ style: 'magnet' }) }),
  },
  {
    name: '3x3 magnet, corner holes only',
    params: buildParams({
      width: 3,
      depth: 3,
      base: base({ style: 'magnet', cornerHolesOnly: true }),
    }),
  },
  {
    name: '2.5x2 standard, half-cell edge',
    params: buildParams({ width: 2.5, depth: 2, base: base({}) }),
  },
  {
    name: '3x3 magnet, L-shaped cellMask',
    params: buildParams({ width: 3, depth: 3, cellMask: L_MASK, base: base({ style: 'magnet' }) }),
  },
  {
    name: '3x3 magnet, half sockets',
    params: buildParams({
      width: 3,
      depth: 3,
      base: base({ style: 'magnet', halfSockets: true }),
    }),
  },
  {
    name: '3x3 chamfered magnet, half sockets',
    params: buildParams({
      width: 3,
      depth: 3,
      base: base({ style: 'magnet', halfSockets: true, magnetChamfer: true }),
    }),
  },
  {
    name: '3x3 chamfered magnet, cellMask splitting a cell into quarters',
    params: buildParams({
      width: 3,
      depth: 3,
      cellMask: QUARTER_MASK,
      base: base({ style: 'magnet', magnetChamfer: true }),
    }),
  },
];

const GRID = 1e4;
const MAX_DEVIATION_MM = 1e-5;

/**
 * Pairs every vertex of `actual` with its own vertex of `expected` in the same
 * 0.0001 mm bucket or the next one, and returns the vertices left unpaired.
 * The next bucket is allowed because both meshes are float32: a copied foot
 * vertex differs from the fused one by about 1e-6 mm, which flips its rounding
 * when it sits on a .xxxx5 boundary. `MAX_DEVIATION_MM` keeps the pairing
 * tighter than the bucket.
 */
function unmatchedVertices(actual: MeshData, expected: MeshData): string[] {
  const bucketKey = (x: number, y: number, z: number): string => `${x},${y},${z}`;
  const buckets = new Map<string, number[]>();
  const ev = expected.vertices;
  for (let i = 0; i < ev.length; i += 3) {
    const key = bucketKey(
      Math.round(ev[i] * GRID),
      Math.round(ev[i + 1] * GRID),
      Math.round(ev[i + 2] * GRID)
    );
    const list = buckets.get(key);
    if (list) list.push(i);
    else buckets.set(key, [i]);
  }
  const av = actual.vertices;
  const unmatched: string[] = [];
  for (let i = 0; i < av.length; i += 3) {
    const [x, y, z] = [av[i], av[i + 1], av[i + 2]];
    const [bx, by, bz] = [Math.round(x * GRID), Math.round(y * GRID), Math.round(z * GRID)];
    let found = false;
    for (let dx = -1; dx <= 1 && !found; dx++) {
      for (let dy = -1; dy <= 1 && !found; dy++) {
        for (let dz = -1; dz <= 1 && !found; dz++) {
          const list = buckets.get(bucketKey(bx + dx, by + dy, bz + dz));
          if (!list) continue;
          const at = list.findIndex(
            (j) =>
              Math.abs(ev[j] - x) <= MAX_DEVIATION_MM &&
              Math.abs(ev[j + 1] - y) <= MAX_DEVIATION_MM &&
              Math.abs(ev[j + 2] - z) <= MAX_DEVIATION_MM
          );
          if (at >= 0) {
            list.splice(at, 1);
            found = true;
          }
        }
      }
    }
    if (!found) unmatched.push(`${x.toFixed(4)},${y.toFixed(4)},${z.toFixed(4)}`);
  }
  return unmatched;
}

function socketTriangles(m: MeshData): number {
  return (m.faceGroups ?? [])
    .filter((g) => g.tag === FeatureTag.SOCKET)
    .reduce((n, g) => n + g.count / 3, 0);
}

function meshesOf(params: BinParams): { fused: MeshData; preview: MeshData; kinds: number } {
  const ctx = createInitialContext(params);
  const dim = ctx.dimensions;
  const spec = baseSocketSpecFor(ctx.params, dim);
  const tolerances = computeTessellationTolerances(false, dim.hasLip, dim.maxDimension);

  const socket = buildBaseSocketFromSpec(spec);
  collectOrigins(socket, FeatureTag.SOCKET, new Map());
  const fused = toIndexedMeshData(
    mesh(socket, {
      tolerance: tolerances.tolerance,
      angularTolerance: tolerances.angularToleranceRad,
    })
  );
  socket.delete();

  const built = buildSocketPreviewMesh(spec, 0, tolerances);
  const preview = toIndexedMeshData(built.mesh, built.edgeLines);
  return { fused, preview, kinds: planSocketFootKinds(spec, () => 0).length };
}

describe('preview socket meshed one foot per kind', () => {
  for (const { name, params } of BINS) {
    it(`${name}: same triangles and vertices as the fused socket`, () => {
      const { fused, preview } = meshesOf(params);
      expect(fused.triangleCount).toBeGreaterThan(0);
      expect(preview.triangleCount).toBe(fused.triangleCount);
      expect(preview.vertices.length).toBe(fused.vertices.length);
      expect(unmatchedVertices(preview, fused)).toEqual([]);
      expect(socketTriangles(preview)).toBe(socketTriangles(fused));
      expect(socketTriangles(preview)).toBe(preview.triangleCount);
      expect(preview.edgeVertices.length).toBeGreaterThan(0);
    });
  }

  it('a uniform magnet grid needs one foot kind', () => {
    const { kinds } = meshesOf(BINS[1].params);
    expect(kinds).toBe(1);
  });

  it('the preview pipeline builds no fused socket, and export still does', () => {
    const params = BINS[1].params;
    const socketCacheSize = (): number =>
      getAllShapeCacheStats().find((s) => s.name === 'socket')?.size ?? -1;

    const preview = getGenerateBin()(params);
    expect(socketTriangles(preview)).toBeGreaterThan(0);
    expect(socketCacheSize()).toBe(0);

    getGenerateBin()(params, undefined, true);
    expect(socketCacheSize()).toBe(1);
  });
});
