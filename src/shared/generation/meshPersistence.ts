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
 *
 * `v31`: a detached margin rail rounds its owned corner up to its whole band,
 * where it stopped at half, so the rail matches the integral plate's corner.
 * `v30`: a baseplate with a solid floor gets the magnet-hole chamfer that it
 * asks for, where the hollow-floor rule dropped it.
 * `v29`: a hinged lid that exports on its top face points its pin bores'
 * teardrop peak down, so the peak is the top of the hole on the print bed.
 * `v28`: a hinged lid with extra height keeps its side walls whole past the
 * hinge wall, and its latch-side plug is relieved to an arc about the axis.
 * `v26`: lid text and label plates lay `flat` text flush, where they engraved
 * and debossed it; plate meshes carry face groups for the two-tone preview.
 * `v25`: the `flat` text mode. A client that predates it keeps the mode in
 * `textDefaults` and engraves the design under the same key.
 * `v24`: `label.removalHole` cuts a notch. A client that predates the field keeps
 * it in params and meshes the design without the notch under the same key.
 * `v17`: a sliding lid's channel is cut through the cavity's entry corner arcs,
 * and the entry wall no longer thins under an overhang on its own side.
 * `v16`: the stacking lip's base plane seats on the wall top rather than
 * `LIP_OVERLAP` under it, so every lipped bin is 0.1mm taller on both kernels.
 * `v14`: additive features union pairwise instead of through the kernel's
 * n-way fuse, and the scoop ramp stands on the floor top; both move every
 * kernel's output for any bin with a scoop, label tab, emboss or rail.
 * `v13`: a half foot now carries magnet/screw holes, so any bin, lid, or plate
 * with a fractional dimension and attachment holes enabled generates different
 * bytes for params it already has an entry under.
 * `v12`: `MeshData` gained `knifeRestMesh`, which entries written before it
 * cannot carry — a knife block would pre-paint without its companion rest
 * until the LRU happened to evict the entry.
 * `v11`: detachable feet changed shape (blind 3mm pins, taper-floored arms)
 * and the layout preview began reading `detachableFeetMesh` off the persisted
 * entry — which pre-change entries cannot carry, and their bodies still have
 * the old through-holes. Without a bump, a linked detachable design keeps
 * rendering its pre-fix mesh until the LRU happens to evict it.
 * `v10`: the kernel id joined the key. Before this, occt-wasm and the
 * brepkit Labs kernel shared one namespace, so switching engines in Labs served
 * the previous engine's mesh for unchanged params.
 * `v9`: brepkit-wasm 3.2.24 reattaches splitter holes, so a slotted no-lip bin
 * gets back the cavity it was rendering solid. Only the Labs kernel's output
 * moved, but one namespace covered both — the last bump that had to.
 * `v8`: label-tab keep-outs on patterned dividers follow `inset` and the
 * anchor edge, so a bin with either cuts a different divider pattern.
 * `v7`: label tabs stopped being forced full-width in socket mode, so
 * the same params cut a different shelf. `useLinkedDesignMeshes` serves a hit
 * without regenerating, so without this bump a linked design in the layout
 * planner would render its pre-fix bin until the entry was evicted.
 */
const MESH_CACHE_VERSION = 'v32';

/**
 * Bumped when only BIN output moves for unchanged params, so the persisted
 * assembly-item previews (their own `item` segment) stay warm. The mirror of
 * {@link itemMeshCacheKey}'s segment.
 *
 * `bin68`: a lid grip leaves the stacking lip whole on the wall that carries a hinge.
 * `bin67`: a low bin with a flat or lid base gets the pads of a magnetic lid that
 * fits it.
 * `bin66`: a bin with detachable feet and a label tab, scoop or other feature
 * keeps the pin or screw holes in its floor after a switch from integral feet.
 * `bin65`: a round pocket with an entry edge is a true circle, where it was a
 * polygon of 64 sides.
 * `bin61`: a cutout or raised shape in a corner takes the cavity's curve, and its scoop
 * follows that curve.
 * `bin60`: an insert stays inside the rounded corners of the cavity and inside a wall that
 * leans in.
 * `bin59`: an insert sits by the left and front edges of its pocket in the
 * interior, and a quarter turn swaps its width and depth.
 * `bin57`: label tab and swappable plate text follows the vertical anchor, where
 * it always sat centred.
 * `bin52`: the floor pattern's holes keep clear of the walls around the cells that
 * a custom shape leaves out.
 * `bin50`: a click lid's rails keep clear of a divider between wide compartments
 * whose grid cells are too narrow for a wall of their own.
 * `bin49`: a fixed-size caption that does not fit at its size also shrinks as
 * one line, and breaks its lines again at each size, so it prints larger or
 * prints where it dropped.
 * `bin48`: a fixed or leaning pocket on a socketed bin stops 0.6mm above the
 * feet, where it cut to their tops and opened the seams between them.
 * `bin47`: a scoop on a lipped bin fills its wall out to the lip only when the
 * ramp rises into the lip's support, so a shorter ramp leaves the wall at its
 * own thickness.
 * `bin46`: a row-wide label shelf drops the dividers under it and no longer
 * cuts the stacking lip above it.
 * `bin45`: a leaned pocket's wall stands upright under its entry edge on the
 * side it leans toward, where the edge rounded a knife edge.
 * `bin44`: under a fixed type size, only a tab caption that cannot hold the
 * size shrinks, where its whole row shrank with it.
 * `bin43`: a leaning pocket keeps its full length and the fill's floor clips
 * it, where its cutter stopped at the fill depth along the lean.
 * `bin42`: a label tab's caption centres on the part of the shelf seen from
 * above, clear of the stacking lip or the divider it hangs from.
 * `bin41`: a leaned pocket's entry round or chamfer follows the whole rim of
 * its opening on the surface, where it met a narrow band at the pivot.
 * `bin40`: an auto scoop no longer shrinks with the compartment's width along
 * its wall, so a narrow compartment builds a larger ramp.
 * `bin39`: a moved divider gets the walls that join it to the walls at its
 * ends, and a compartment beside a wall moved straight keeps its scoop.
 * `bin38`: a slide tray's preview mesh carries the X and Y of its rail, which
 * an overhang or a pull tab moves off the origin.
 * `bin37`: where a lightweight pad comes within 0.4mm of closing the corner of
 * its cup, the cup keeps that corner solid up to the pad's top, so a 9mm
 * magnet no longer meshes with open edges.
 * `bin35`: a lightweight pad around a magnet over 7.2mm is clipped to its
 * foot, so it no longer stands out of the foot's side at the bottom edge.
 * `bin33`: on a grid smaller than 42mm, detachable feet drill the corners an
 * integral foot drills in the same cell, and none when the cell centres its
 * hole.
 * `bin34`: with corner-only holes, a half foot judges a moved corner hole by
 * the widest mouth it opens, so a screw wider than the chamfered magnet no
 * longer counts the chamfer twice.
 * `bin31`: a foot hole too wide for its spec corner (over about 8.8mm, 7.2mm
 * chamfered) moves in until its mouth keeps a printable wall to the flank.
 * `bin30`: with corner-only holes, a half foot at the bin's edge drills its
 * corner the same distance from that edge as a full foot does, not centred.
 * `bin29`: a kumiko lattice on a rounded corner is cut as open cells on flat
 * facets, so its strut sides are planes.
 * `bin28`: on a wall thinner than 1.2mm, the stacking lip's angled support runs
 * on at 45° to the wall's inner face, where it stopped over a flat ledge.
 * `bin27`: a leaned pocket with an entry edge carries its rim far enough past
 * the mouth to clear the whole opening, instead of roofing over its high side.
 * `bin26`: overhang feet split at the main feet's seams when the half cell
 * sits on the left or front, under a half-foot lattice, and beside an exact
 * fractional edge foot.
 * `bin25`: with interior walls on, an outer wall cutout carries through the
 * dividers in its path instead of a window centred on each divider.
 * `bin24`: on a bin with wall cutouts, the interior fillet climbs every finger
 * scoop ramp no cutout reaches, so that ramp is one smooth arc, not chords.
 * `bin23`: a wall cutout on a bin with extra wall height runs up through the
 * collar to the rim, instead of leaving a band of wall across the opening.
 * `bin22`: a Nesting body keeps the colour tags of its lip, label tab and label
 * support, so its faces group as a raised tray body's do.
 * `bin21`: a notched lip's inner face comes from one cut, not two laid over
 * each other, so it has fewer faces and a Nesting body with notches builds.
 * `bin20`: embossed label-tab text on a wall under about 1.1mm keeps its full
 * height and its Text color, where the footprint clip cut it to a sliver.
 * `bin19`: a half-socket bin's overhang feet split at the main feet's
 * half-unit seams instead of running whole grid units.
 * `bin18`: an interior fillet stops level with a label tab held below the
 * ceiling, instead of standing proud of the tab's border.
 * `bin17`: a hinged lid keeps its snap catch whole under a grip whose bin lip
 * is dipped.
 * `bin16`: a funnel wall cutout's top round-over lands tangent to its slope.
 * `bin15`: a scoop wall cutout's top round-over is no longer held short by a
 * bottom fillet the scoop never draws.
 * `bin14`: drainage holes keep clear of a leaning divider's root through the floor.
 * `bin13`: a detachable foot's pins stop 1mm short of their holes' ends.
 * `bin12`: a detachable foot's pins stop short of the end of their holes.
 * `bin11`: a slanted bin's end support stands on the bin's own foot lattice
 * or half sockets, so it seats beside a bin half a unit off the grid.
 * `bin10`: a solid bin with a sliding lid carries the lid's channel in the
 * recess above its fill.
 * `bin9`: a hinged bin's hinge wall rises to meet a lid with extra height,
 * whose plate stays at its stock thickness, and both parts' hinges follow a
 * cavity an overhang moves along the axis.
 * `bin7`: a chamfered pocket inside a shallower one is chamfered at that floor.
 * `bin6`: a path pocket with a curve tighter than its clearance plus entry
 * chamfer keeps both, held back only at that curve, instead of a straight wall.
 * `bin5`: a flat base's floor follows the wall instead of the spec floor, and a
 * raised floor under a wall below 1mm no longer reaches past the body's
 * underside.
 * `bin4`: a low-profile bin's ridge relief lifts every underside region with
 * no foot above it, so an overhang or a footless fractional strip sits higher.
 * `bin3`: a low-profile bin's ridge relief stays off the feet's top faces, so
 * its outer wall runs flush into the feet with no groove above them.
 * `bin2`: a full-width label tab's socket counts the walls at its ends, so a
 * 2u or 3u bin on thick walls cuts a wider plate's pocket.
 * `bin1`: a lipless bin's sliding-lid entry window no longer ramps through the
 * rim, so its entry corners keep their full wall height.
 */
const BIN_MESH_REVISION = 'bin68';

/**
 * Per-kernel revision, bumped when only THAT kernel's output moves for
 * unchanged params — a brepkit-wasm or occt-wasm upgrade, or a fix in a
 * kernel-specific code path. Bumping one leaves the other kernel's namespace
 * (and its warm entries) untouched.
 *
 * occt-wasm `r1`: brepjs 18.124.8.
 * brepkit `r1`: brepkit-wasm 3.2.28 — the interface-family winding and
 * cap-synthesis fixes move insert/cutout output that reaches a coplanar
 * interface, and the deep-cutout chain is now exact.
 * brepkit `r2`: brepkit-wasm 3.2.36 — the base-fuse island fix moves output
 * for every multi-foot bin (the feet-to-base interface), restoring exact
 * fuses across the scenario catalog.
 * brepkit `r3`: brepkit-wasm 3.2.37 — the hole-weave collinear-overlap fix
 * makes the label-bracket fuse exact (58 analytic faces replace the
 * 121-face fallback mesh), moving output for every bracket-labeled bin.
 *
 * occt-wasm `r7`: a crash of the kernel that a builder caught ends as an error,
 * where it was stored as a preview without that part.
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
