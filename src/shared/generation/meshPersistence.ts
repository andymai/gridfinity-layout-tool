/**
 * Cross-session persistence for generated bin preview meshes.
 *
 * The bin-designer's in-memory caches (worker `shapeCache`, undo-history
 * `meshCacheManager`) do not survive a page reload, so reopening a saved custom
 * bin re-pays the full cold start: ~2-4s to load occt-wasm plus ~1-2s to run the
 * generation pipeline. The tessellated preview mesh is deterministic for a given
 * set of params (tolerance is a pure function of dimensions at `forExport=false`)
 * and `MeshData` is structured-clone-serializable, so we persist it in IndexedDB
 * keyed by a hash of the params plus the kernel that produced them. On the next
 * open the exact mesh paints in tens of ms as a pre-draft while the worker warms
 * up and regenerates to confirm it.
 *
 * This is a fast pre-paint only — never a source of truth. Exports always
 * regenerate (they need the watertight fused shell), so a stale entry can never
 * corrupt an exported model; the worst case is a momentary wrong preview that
 * the background regeneration immediately replaces.
 */

import { createDbAccessor } from '@/core/storage/backends/openSingleton';
import { isAppDataCleared } from '@/core/storage/dataCleared';
import { MESH_CACHE_DB_NAME } from '@/core/storage/storageKeys';
import type { BinParams } from '@/shared/types/bin';
import type { GridfinityItem } from '@/shared/types/item';
import type { KernelName } from '@/shared/generation/bridge';
import type { MeshData } from '@/shared/types/generation';
import { meshDataByteSize } from './meshBytes';
import { recordMeshCache } from './meshCacheMetric';
import { createLogger } from '@/core/logger';
import { djb2 } from '@/shared/utils/djb2';
import { stableJson } from '@/shared/utils/stableJson';

const logger = createLogger('MeshPersistence');

const DB_NAME = MESH_CACHE_DB_NAME;
const DB_VERSION = 1;
const BIN_MESHES_STORE = 'binMeshes';
// Size/timestamp metadata lives in its own store so eviction can walk it
// without deserializing the (large) mesh buffers from `binMeshes`.
const META_STORE = 'binMeshMeta';

/**
 * Bumped whenever the generated mesh bytes can change for the same params on
 * EVERY kernel — a tessellation-tolerance change, or a geometry fix in the
 * kernel-independent pipeline. A bump changes every key, so old entries never
 * match again and are evicted by the LRU budget. For a change that only moves
 * one kernel's output, bump that kernel's {@link KERNEL_MESH_REVISION} entry
 * instead, so the other kernel's users keep their warm cache; for one that
 * only moves bins, bump {@link BIN_MESH_REVISION}.
 */
const MESH_CACHE_VERSION = 'v32';

/**
 * Bumped when only BIN output moves for unchanged params, so the persisted
 * assembly-item previews (their own `item` segment) stay warm. The mirror of
 * {@link itemMeshCacheKey}'s segment.
 */
const BIN_MESH_REVISION = 'bin68';

/**
 * Per-kernel revision, bumped when only THAT kernel's output moves for
 * unchanged params — a brepkit-wasm or occt-wasm upgrade, or a fix in a
 * kernel-specific code path. Bumping one leaves the other kernel's namespace
 * (and its warm entries) untouched.
 *
 * `manifold` is the draft-preview kernel; its meshes are never persisted, but
 * the map is total so a future caller cannot fall through to `undefined`.
 */
const KERNEL_MESH_REVISION: Record<KernelName, string> = {
  'occt-wasm': 'r7',
  brepkit: 'r6',
  manifold: 'r1',
};

/** Evict oldest entries once the total stored mesh bytes exceed this budget. */
let maxCacheBytes = 64 * 1024 * 1024;

interface StoredMesh {
  readonly key: string;
  readonly mesh: MeshData;
}

/** Lightweight per-entry metadata (no mesh buffers) used to drive LRU eviction. */
interface MeshMeta {
  readonly key: string;
  readonly byteSize: number;
  /** Monotonic recency stamp (updated on every write/touch, not creation time). */
  readonly ts: number;
}

/** Whether IndexedDB is usable in this environment (absent in SSR / some test runs). */
function hasIndexedDb(): boolean {
  return typeof indexedDB !== 'undefined';
}

// Strictly-monotonic recency stamp: wall-clock when it advances, else +1, so
// entries written in the same millisecond still order deterministically in the
// `byTs` index (keeps LRU eviction "oldest-first" under bursty writes).
let lastStamp = 0;
function nextStamp(): number {
  const now = Date.now();
  lastStamp = now > lastStamp ? now : lastStamp + 1;
  return lastStamp;
}

const meshDb = createDbAccessor({
  name: DB_NAME,
  version: DB_VERSION,
  upgrade(db) {
    if (!db.objectStoreNames.contains(BIN_MESHES_STORE)) {
      db.createObjectStore(BIN_MESHES_STORE, { keyPath: 'key' });
    }
    if (!db.objectStoreNames.contains(META_STORE)) {
      const meta = db.createObjectStore(META_STORE, { keyPath: 'key' });
      meta.createIndex('byTs', 'ts', { unique: false });
    }
  },
  closeOnVersionChange: true,
});

/**
 * Content-addressed cache key for a bin's preview mesh, namespaced by the
 * kernel that generated it.
 *
 * `kernel` is required rather than resolved here: the same params produce
 * different bytes on each kernel, and a caller that reads a key it did not
 * generate under gets the other engine's mesh. Pass `getActiveKernel`
 * from `@/shared/generation/bridge` — the bridge is constructed from the same
 * resolution, and the Labs engine toggle forces a reload before it can change.
 */
export function binMeshCacheKey(params: BinParams, kernel: KernelName): string {
  const revision = KERNEL_MESH_REVISION[kernel];
  return `${MESH_CACHE_VERSION}:${kernel}-${revision}:${BIN_MESH_REVISION}:${djb2(stableJson(params))}`;
}

/**
 * Content-addressed cache key for a non-bin item's preview mesh (envelope +
 * discriminated structure). Same kernel-namespacing contract as
 * {@link binMeshCacheKey}; the `item:` segment keeps the two content spaces
 * from ever colliding on a hash.
 */
export function itemMeshCacheKey(item: GridfinityItem, kernel: KernelName): string {
  const revision = KERNEL_MESH_REVISION[kernel];
  // Raise the `item` number when an item builds other geometry from the same
  // structure: unlike the revision above, it leaves the cached bins valid.
  return `${MESH_CACHE_VERSION}:${kernel}-${revision}:item4:${djb2(stableJson(item))}`;
}

/**
 * Load a persisted preview mesh, or `null` on miss / unavailable store / error.
 * Never throws — a failed read simply means "no pre-draft", and the worker still
 * generates the exact mesh.
 */
export async function loadPersistedBinMesh(
  key: string,
  kind: 'bin' | 'item' = 'bin'
): Promise<MeshData | null> {
  const mesh = await readPersistedMesh(key);
  recordMeshCache(kind, 'persisted', mesh !== null);
  return mesh;
}

async function readPersistedMesh(key: string): Promise<MeshData | null> {
  if (!hasIndexedDb()) return null;
  try {
    const db = await meshDb.get();
    const stored = (await db.get(BIN_MESHES_STORE, key)) as StoredMesh | undefined;
    return stored?.mesh ?? null;
  } catch (e) {
    logger.warn('Failed to load persisted mesh', { error: String(e) });
    return null;
  }
}

/**
 * Persist a preview mesh (fire-and-forget). Refreshes the recency stamp on
 * repeats so the entry stays LRU-fresh, then evicts oldest entries over the
 * byte budget. All failures are swallowed — persistence must never block
 * generation.
 */
export function savePersistedBinMesh(key: string, mesh: MeshData): void {
  if (!hasIndexedDb()) return;
  void persistMesh(key, mesh);
}

/**
 * Awaitable core of {@link savePersistedBinMesh}; resolves after eviction.
 *
 * Each IndexedDB transaction issues all its ops synchronously and awaits only
 * `tx.done` — never an `await` *between* ops inside a live transaction. WebKit
 * auto-commits a transaction as soon as its microtask queue drains, so an
 * `await` gap mid-transaction throws `TransactionInactiveError` on iOS/Safari
 * (see `src/core/cqrs/store/eventStore.ts`). Reads used to plan eviction happen
 * in their own single-request calls (`getAllFromIndex`), outside any open write.
 */
async function persistMesh(key: string, mesh: MeshData): Promise<void> {
  try {
    const meta: MeshMeta = { key, byteSize: meshDataByteSize(mesh), ts: nextStamp() };
    await meshDb.run(async (db) => {
      if (isAppDataCleared()) return;
      const writeTx = db.transaction([BIN_MESHES_STORE, META_STORE], 'readwrite');
      await Promise.all([
        writeTx.objectStore(BIN_MESHES_STORE).put({ key, mesh } satisfies StoredMesh),
        writeTx.objectStore(META_STORE).put(meta),
        writeTx.done,
      ]);

      // Plan eviction from the metadata store only (no mesh buffers), ascending by
      // recency stamp — a single indexed read, not a cursor walk over a live tx.
      const metas = (await db.getAllFromIndex(META_STORE, 'byTs')) as MeshMeta[];
      let total = metas.reduce((sum, m) => sum + m.byteSize, 0);
      if (total <= maxCacheBytes) return;

      const evictTx = db.transaction([BIN_MESHES_STORE, META_STORE], 'readwrite');
      const meshes = evictTx.objectStore(BIN_MESHES_STORE);
      const metaStore = evictTx.objectStore(META_STORE);
      const deletes: Promise<void>[] = [];
      for (const entry of metas) {
        if (total <= maxCacheBytes) break;
        deletes.push(meshes.delete(entry.key), metaStore.delete(entry.key));
        total -= entry.byteSize;
      }
      await Promise.all([...deletes, evictTx.done]);
    });
  } catch (e) {
    logger.warn('Failed to persist mesh', { error: String(e) });
  }
}

/** Test-only: awaitable save (resolves after the write + eviction settle). */
export function __savePersistedBinMeshForTests(key: string, mesh: MeshData): Promise<void> {
  return persistMesh(key, mesh);
}

/** Test-only: override the eviction byte budget (defaults back to 64 MB). */
export function __setMaxCacheBytesForTests(bytes = 64 * 1024 * 1024): void {
  maxCacheBytes = bytes;
}

/** Test-only: close and drop the cached connection so the DB can be deleted. */
export function __resetMeshDbForTests(): void {
  meshDb.close();
}
