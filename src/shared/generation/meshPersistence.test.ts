// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import type { MeshData } from '@/shared/types/generation';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants/defaults';
import { binParamsToItem } from '@/shared/types/itemAdapter';
import { _resetAppDataCleared, beginDataClear } from '@/core/storage/dataCleared';
import {
  binMeshCacheKey,
  itemMeshCacheKey,
  loadPersistedBinMesh,
  savePersistedBinMesh,
  __savePersistedBinMeshForTests as saveMesh,
  __setMaxCacheBytesForTests,
  __resetMeshDbForTests,
} from './meshPersistence';

const recordMeshCache = vi.hoisted(() => vi.fn());
vi.mock('./meshCacheMetric', () => ({ recordMeshCache }));

const DB_NAME = 'gridfinity-mesh-cache';

function deleteDb(): Promise<void> {
  return new Promise((resolve) => {
    const req = indexedDB.deleteDatabase(DB_NAME);
    req.onsuccess = () => resolve();
    req.onerror = () => resolve();
    req.onblocked = () => resolve();
  });
}

/** Minimal deterministic mesh; `fill` makes byte content assertable. */
function makeMesh(overrides: Partial<MeshData> = {}): MeshData {
  return {
    vertices: new Float32Array([0, 0, 0, 1, 1, 1]),
    normals: new Float32Array([0, 0, 1, 0, 0, 1]),
    indices: new Uint32Array([0, 1, 2]),
    edgeVertices: new Float32Array([0, 0, 0, 1, 0, 0]),
    triangleCount: 1,
    ...overrides,
  };
}

beforeEach(async () => {
  __resetMeshDbForTests();
  await deleteDb();
});

afterEach(() => {
  __resetMeshDbForTests();
  __setMaxCacheBytesForTests(); // restore the 64MB default
});

describe('binMeshCacheKey', () => {
  it('is stable regardless of param key order', () => {
    const a = binMeshCacheKey({ ...DEFAULT_BIN_PARAMS }, 'occt-wasm');
    const reordered = Object.fromEntries(
      Object.entries(DEFAULT_BIN_PARAMS).reverse()
    ) as typeof DEFAULT_BIN_PARAMS;
    const b = binMeshCacheKey(reordered, 'occt-wasm');
    expect(a).toBe(b);
  });

  it('changes when any param changes', () => {
    const base = binMeshCacheKey(DEFAULT_BIN_PARAMS, 'occt-wasm');
    const wider = binMeshCacheKey(
      { ...DEFAULT_BIN_PARAMS, width: DEFAULT_BIN_PARAMS.width + 1 },
      'occt-wasm'
    );
    expect(wider).not.toBe(base);
  });

  it('keeps two short captions apart', () => {
    const letters = Array.from('ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789');
    const captions = letters.flatMap((a) => letters.map((b) => a + b));
    const keys = captions.map((floorText) =>
      binMeshCacheKey({ ...DEFAULT_BIN_PARAMS, surfaceText: { floorText } }, 'occt-wasm')
    );
    expect(new Set(keys).size).toBe(captions.length);
  });

  it('keys a mesh ref by its hash: one key per mesh, the same key for copies', () => {
    const ref = (hash: string) => ({
      name: 'tool',
      hash,
      triangleCount: 4,
      sizeMm: { x: 1, y: 1, z: 1 },
      bytes: 10,
    });
    const keyFor = (hash: string) =>
      binMeshCacheKey({ ...DEFAULT_BIN_PARAMS, meshAssets: { m1: ref(hash) } }, 'occt-wasm');
    expect(keyFor('a'.repeat(64))).not.toBe(keyFor('b'.repeat(64)));
    expect(keyFor('a'.repeat(64))).toBe(keyFor('a'.repeat(64)));
  });

  it('is prefixed with the cache version so a bump orphans old keys', () => {
    expect(binMeshCacheKey(DEFAULT_BIN_PARAMS, 'occt-wasm')).toMatch(/^v\d/);
  });

  // A bins-only bump that moved the shared prefix also orphaned every cached
  // assembly-item preview, which nothing about the change touched.
  it('carries a bin revision that item keys do not share', () => {
    const bin = binMeshCacheKey(DEFAULT_BIN_PARAMS, 'occt-wasm');
    const item = itemMeshCacheKey(binParamsToItem(DEFAULT_BIN_PARAMS), 'occt-wasm');
    const [binVersion, binKernel, binRevision] = bin.split(':');
    const [itemVersion, itemKernel, itemSegment] = item.split(':');
    expect([itemVersion, itemKernel]).toEqual([binVersion, binKernel]);
    expect(binRevision).toMatch(/^bin\d+$/);
    expect(itemSegment).toMatch(/^item\d+$/);
  });

  // The layout serves a hit without a rebuild, so this bin would never show the
  // pads that its magnetic lid needs.
  it('leaves behind a low flat bin that was saved without its lid magnet pads', async () => {
    const params = {
      ...DEFAULT_BIN_PARAMS,
      height: 2,
      heightUnitMm: 3,
      base: { ...DEFAULT_BIN_PARAMS.base, style: 'flat' as const, stackingLip: true },
      lid: { ...DEFAULT_BIN_PARAMS.lid, enabled: true, attachment: 'magnetic' as const },
    };
    const key = binMeshCacheKey(params, 'occt-wasm');
    await saveMesh(key.replace(/:bin\d+:/, ':bin66:'), makeMesh());

    expect(await loadPersistedBinMesh(key)).toBeNull();
  });

  // The two engines wrote unchanged params into one namespace, so
  // switching kernels in Labs served the previous engine's mesh.
  it('gives each kernel its own namespace for identical params', () => {
    const occt = binMeshCacheKey(DEFAULT_BIN_PARAMS, 'occt-wasm');
    const brepkit = binMeshCacheKey(DEFAULT_BIN_PARAMS, 'brepkit');
    expect(brepkit).not.toBe(occt);
  });

  it('does not cross-hit between kernels through the store', async () => {
    const occtKey = binMeshCacheKey(DEFAULT_BIN_PARAMS, 'occt-wasm');
    const brepkitKey = binMeshCacheKey(DEFAULT_BIN_PARAMS, 'brepkit');
    await saveMesh(occtKey, makeMesh());

    expect(await loadPersistedBinMesh(occtKey)).not.toBeNull();
    expect(await loadPersistedBinMesh(brepkitKey)).toBeNull();
  });
});

describe('persistence round-trip', () => {
  it('returns null on a miss', async () => {
    expect(await loadPersistedBinMesh('nope')).toBeNull();
  });

  it('round-trips a mesh including face groups, coarse LOD, and lid', async () => {
    const mesh = makeMesh({
      faceGroups: [{ start: 0, count: 3, tag: 1 }],
      coarseLOD: {
        vertices: new Float32Array([2, 2, 2]),
        indices: new Uint32Array([0]),
        triangleCount: 1,
      },
      lidMesh: {
        vertices: new Float32Array([9, 9, 9]),
        normals: new Float32Array([1, 0, 0]),
        indices: new Uint32Array([0]),
        edgeVertices: new Float32Array([9, 9, 9]),
        triangleCount: 1,
      },
    });

    await saveMesh('k1', mesh);

    const loaded = await loadPersistedBinMesh('k1');
    expect(loaded).not.toBeNull();
    expect(Array.from(loaded!.vertices)).toEqual([0, 0, 0, 1, 1, 1]);
    expect(loaded!.faceGroups?.[0]).toMatchObject({ start: 0, count: 3, tag: 1 });
    expect(Array.from(loaded!.coarseLOD!.vertices)).toEqual([2, 2, 2]);
    expect(Array.from(loaded!.lidMesh!.vertices)).toEqual([9, 9, 9]);
  });

  it('overwrites an existing entry under the same key', async () => {
    await saveMesh('k1', makeMesh({ triangleCount: 1 }));
    await saveMesh('k1', makeMesh({ triangleCount: 42 }));

    const loaded = await loadPersistedBinMesh('k1');
    expect(loaded!.triangleCount).toBe(42);
  });

  it('keeps no mesh of a preview that finishes during a data clear', async () => {
    beginDataClear(false);
    await saveMesh('late', makeMesh());
    _resetAppDataCleared();
    expect(await loadPersistedBinMesh('late')).toBeNull();
  });

  it('savePersistedBinMesh (fire-and-forget) also persists', async () => {
    savePersistedBinMesh('k-ff', makeMesh({ triangleCount: 7 }));
    // Poll for the detached write to land — generous budget so a slow-CI
    // IndexedDB tick doesn't flake the test (still returns as soon as it's set).
    let loaded = await loadPersistedBinMesh('k-ff');
    for (let i = 0; i < 200 && !loaded; i++) {
      await new Promise((r) => setTimeout(r, 10));
      loaded = await loadPersistedBinMesh('k-ff');
    }
    expect(loaded).not.toBeNull();
    expect(loaded?.triangleCount).toBe(7);
  });
});

describe('cache metrics', () => {
  it('counts a miss, then a hit, under the kind the caller names', async () => {
    recordMeshCache.mockClear();
    await loadPersistedBinMesh('k-metrics', 'item');
    await saveMesh('k-metrics', makeMesh());
    await loadPersistedBinMesh('k-metrics', 'item');

    expect(recordMeshCache.mock.calls).toEqual([
      ['item', 'persisted', false],
      ['item', 'persisted', true],
    ]);
  });

  it('counts a bin lookup when the caller names no kind', async () => {
    recordMeshCache.mockClear();
    await loadPersistedBinMesh('k-bin');

    expect(recordMeshCache).toHaveBeenCalledWith('bin', 'persisted', false);
  });
});

describe('eviction', () => {
  it('drops the oldest entries once the byte budget is exceeded', async () => {
    // Tiny budget so the eviction path is exercised without writing ~70MB.
    // Each mesh is ~64 bytes of vertices; a 400-byte budget holds only a few.
    __setMaxCacheBytesForTests(400);
    const small = () => makeMesh({ vertices: new Float32Array(16) }); // 64 bytes
    for (let i = 0; i < 20; i++) {
      await saveMesh(`k${i}`, small());
    }

    // The very first entries should have been evicted; recent ones survive.
    expect(await loadPersistedBinMesh('k0')).toBeNull();
    expect(await loadPersistedBinMesh('k19')).not.toBeNull();
  });
});
