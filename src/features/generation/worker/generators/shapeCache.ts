/**
 * Shape caching layer for bin generation.
 *
 * LRU caches for expensive intermediate shapes. Each stores recent results
 * and their cache keys, returning a clone on hit. This avoids rebuilding
 * shapes whose parameters haven't changed between generation calls.
 *
 * Switching between bin sizes now hits cache instead of rebuilding, since
 * the LRU retains up to 5 recent entries per shape type.
 *
 * Cache hierarchy (rough timing share):
 * - socketCache: lofts + fuseAll + cutAll holes (~30% of CAD time)
 * - lipCache: sweep + fillet (~10-15% of CAD time)
 * - boxCache: extrude + shell (~10% of CAD time)
 * - shellCache: assembled base + box + lip (~15% of CAD time for the 2-3 fuses)
 * - patternTemplateCache: pattern shape template (single-entry, cheap to rebuild)
 */

import { clone, translate, unwrap } from 'brepjs';
import type { Shape3D } from 'brepjs';
import type { CacheStats } from './lruCache';
import { LRUCache, runEach } from './lruCache';
import { buildCacheKey, quantize, compactKey } from './cacheKeyUtils';
import { resolvePitch, pitchKeySegments, type GridUnitInput } from './gridPitch';
import { GRIDFINITY } from '@/shared/constants/bin';
import type { MagnetAnchor } from '@/core/types';
import { DEFAULT_MAGNET_ANCHOR } from '@/core/types';
import { clearSocketMeshCache } from './socketMeshCache';
import { clearTextMetricsMemo } from './textBuilder';
import {
  clearTextSolidCache,
  getTextSolidCacheStats,
  resetTextSolidCacheStats,
} from './textSolidCache';

/** Dispose callback for LRU caches holding WASM-backed shapes. */
const disposeShape = (_key: string, shape: Shape3D): void => {
  shape.delete();
};

/** Clone a shape from an LRU cache hit, or return null on miss. Caller owns the clone. */
function cloneFromCache(cache: LRUCache<Shape3D>, key: string): Shape3D | null {
  const shape = cache.get(key);
  return shape !== undefined ? unwrap(clone(shape)) : null;
}

/**
 * Create a cloning cache accessor pair for an LRU cache.
 * On get: returns a clone of the cached shape (caller owns the clone).
 * On set: stores the shape and returns a clone (caller owns the clone, cache owns the original).
 */
function createCloningAccessors(cache: LRUCache<Shape3D>): {
  get: (key: string) => Shape3D | null;
  set: (key: string, shape: Shape3D) => Shape3D;
} {
  return {
    get(key: string): Shape3D | null {
      return cloneFromCache(cache, key);
    },
    set(key: string, shape: Shape3D): Shape3D {
      cache.set(key, shape);
      return unwrap(clone(shape));
    },
  };
}

/** LRU shape caches — sized for iterative design workflows (3-4x previous sizes) */
const socketCache = new LRUCache<Shape3D>('socket', 20, disposeShape);
const lipCache = new LRUCache<Shape3D>('lip', 20, disposeShape);
const boxCache = new LRUCache<Shape3D>('box', 20, disposeShape);
const shellCache = new LRUCache<Shape3D>('shell', 15, disposeShape);
// Post-boolean body (shell + features cut/fused in), keyed on shell + feature
// geometry. Lets a metadata-only edit (label text, notes, category) reuse the
// booleaned body and skip the whole boolean stage — mirrors the baseplate's
// slabWithPocketsCache resume. Like shellCache it holds BASE/LIP/feature
// face-origin tags, so reads must preserve metadata (see getBinBodyCache).
const binBodyCache = new LRUCache<Shape3D>('bin-body', 12, disposeShape);
// Detachable-feet body with its floor holes cut, keyed on the shell key plus the
// hole inputs. Separate from shellCache so a feet design does not take two of
// its entries. Same face-origin handling as shellCache.
const feetHoledBodyCache = new LRUCache<Shape3D>('feet-holed-body', 8, disposeShape);
// Base socket with the floor pattern's drainage holes cut through it, keyed on
// the socket and the pattern. Same face-origin handling as binBodyCache.
const carvedSocketCache = new LRUCache<Shape3D>('carved-socket', 6, disposeShape);

// Per-cell-size loft templates. A uniform grid lofts one cell socket and clones
// it per position instead of re-lofting every cell (mirrors the baseplate
// pocket template). Keyed on intrinsic cell size + profile detail, so it's
// placement-invariant and shared across grids of any layout.
const cellSocketTemplateCache = new LRUCache<Shape3D>('cell-socket-template', 16, disposeShape);

const socket = createCloningAccessors(socketCache);
const box = createCloningAccessors(boxCache);
const lip = createCloningAccessors(lipCache);
const cellSocketTemplate = createCloningAccessors(cellSocketTemplateCache);

/** Single-entry caches — pattern template is cheap; lastSolid is always the latest */
interface CacheEntry {
  key: string;
  shape: Shape3D;
}

let patternTemplateCache: CacheEntry | null = null;
let lastSolid: Shape3D | null = null;
let lastSolidIsExportQuality = false;
/** Fingerprint of the params `lastSolid` was built from; null when unknown. */
let lastSolidIdentity: string | null = null;

/**
 * Feature tool caches — created lazily by builder name.
 * New builders automatically get their own LRU cache on first use.
 */
const featureToolCaches = new Map<string, LRUCache<Shape3D>>();

/**
 * Caches holding a whole tool set per key, created lazily by name. A builder
 * that emits one tool per window can emit more tools than a per-shape LRU
 * holds, evicting its own first entries before reading them back.
 * The budget counts shapes, not sets, so a few large sets cannot pin an
 * unbounded number of WASM solids.
 */
const shapeSetCaches = new Map<string, LRUCache<readonly Shape3D[]>>();
const SHAPE_SET_BUDGET = 256;

const disposeShapeSet = (_key: string, shapes: readonly Shape3D[]): void => {
  for (const shape of shapes) shape.delete();
};

function getOrCreateShapeSetCache(name: string): LRUCache<readonly Shape3D[]> {
  let cache = shapeSetCaches.get(name);
  if (!cache) {
    cache = new LRUCache<readonly Shape3D[]>(
      `set-${name}`,
      SHAPE_SET_BUDGET,
      disposeShapeSet,
      (shapes) => shapes.length
    );
    shapeSetCaches.set(name, cache);
  }
  return cache;
}

/** Clones of every shape in a cached set, or null on miss. Caller owns the clones. */
export function getShapeSetCache(name: string, key: string): Shape3D[] | null {
  const cached = getOrCreateShapeSetCache(name).get(key);
  return cached === undefined ? null : cached.map((shape) => unwrap(clone(shape)));
}

/** Store a set; the cache owns the shapes from here on. */
export function setShapeSetCache(name: string, key: string, shapes: readonly Shape3D[]): void {
  getOrCreateShapeSetCache(name).set(key, shapes);
}

/** Get or create a feature cache by name. */
function getOrCreateFeatureCache(name: string): LRUCache<Shape3D> {
  let cache = featureToolCaches.get(name);
  if (!cache) {
    cache = new LRUCache<Shape3D>(`feature-${name}`, 12, disposeShape);
    featureToolCaches.set(name, cache);
  }
  return cache;
}

const staticLruCaches: readonly LRUCache<Shape3D>[] = [
  socketCache,
  lipCache,
  boxCache,
  shellCache,
  cellSocketTemplateCache,
  binBodyCache,
  feetHoledBodyCache,
  carvedSocketCache,
];

export function socketCacheKey(
  gridW: number,
  gridD: number,
  withMagnet: boolean,
  withScrew: boolean,
  magnetRadius: number,
  magnetDepth: number,
  screwRadius: number,
  forExport: boolean,
  halfSockets: boolean,
  latticeKey: string,
  gridUnitMm: GridUnitInput = GRIDFINITY.GRID_SIZE,
  maskHash?: string,
  fractionalEdgeX: 'start' | 'end' = 'end',
  fractionalEdgeY: 'start' | 'end' = 'end',
  anchor: MagnetAnchor = DEFAULT_MAGNET_ANCHOR,
  holeStyleKey = '',
  socketHeight: number = GRIDFINITY.SOCKET_HEIGHT,
  cornersOnly = false
): string {
  // Only append when non-default so 'end'/'end' keys stay byte-identical to
  // pre-feature keys (no needless cache invalidation; existing tests stable).
  const fracSegments =
    fractionalEdgeX === 'end' && fractionalEdgeY === 'end'
      ? []
      : [`frac:${fractionalEdgeX}:${fractionalEdgeY}`];
  // X pitch occupies the legacy gridUnitMm slot; the Y pitch is appended only
  // for a non-square grid so square keys stay byte-identical.
  const pitch = resolvePitch(gridUnitMm);
  const pitchSegments = pitchKeySegments(pitch, quantize);
  // Legacy 'center' anchor only shifts the attachment bores on a grid larger
  // than the standard 42mm, and only when SOME bore is cut — magnets or
  // screws, which share the same anchor-derived positions
  // (`magnetPositionsForCell` has no magnet gate). Otherwise it's
  // byte-identical to 'edge', so append the segment only then — existing
  // 'edge'/≤42mm keys stay stable and no cache is needlessly invalidated.
  // Check BOTH axes: an anisotropic bin grid (e.g. 42×50) shifts only the Y
  // bores under 'center', so keying on pitch.x alone would collide
  // edge/center and reuse wrong geometry.
  const standardPitch = GRIDFINITY.GRID_SIZE;
  const anchorSegments =
    anchor === 'center' &&
    (withMagnet || withScrew) &&
    (pitch.x > standardPitch || pitch.y > standardPitch)
      ? ['anchor:center']
      : [];
  return compactKey(
    buildCacheKey(
      'v2',
      quantize(gridW),
      quantize(gridD),
      quantize(pitch.x),
      ...pitchSegments,
      withMagnet,
      withScrew,
      quantize(magnetRadius),
      quantize(magnetDepth),
      quantize(screwRadius),
      forExport,
      // Legacy slot: the half-socket boolean. Feet only ever varied with that
      // flag until, so a non-default foot lattice appends a segment
      // instead of rewriting this one — a older key stays byte-identical.
      halfSockets,
      ...(latticeKey ? [latticeKey] : []),
      maskHash ?? 'rect',
      ...fracSegments,
      ...anchorSegments,
      ...(holeStyleKey ? [`hole:${holeStyleKey}`] : []),
      ...(quantize(socketHeight) !== quantize(GRIDFINITY.SOCKET_HEIGHT)
        ? [`sh${quantize(socketHeight)}`]
        : []),
      ...(cornersOnly ? ['corners'] : [])
    )
  );
}

export const getSocketCache = socket.get;
export const setSocketCache = socket.set;
export const getBoxCache = box.get;
export const setBoxCache = box.set;
export const getLipCache = lip.get;
export const setLipCache = lip.set;

/**
 * Get/set a per-cell-size socket loft template. `get` returns a clone the
 * caller owns (register + translate it); `set` stores the original and returns
 * a clone. Lets the socket grid clone one loft per cell instead of re-lofting.
 */
export const getCellSocketTemplateCache = cellSocketTemplate.get;
export const setCellSocketTemplateCache = cellSocketTemplate.set;

export function getShellCache(key: string): Shape3D | null {
  const cached = shellCache.get(key);
  if (cached === undefined) return null;
  // `clone()` rewraps the topology in a new JS Shape, but the face-origin
  // WeakMap is keyed by `.wrapped` and does not follow. A zero-vector
  // `translate` goes through `translateWithHistory` and calls
  // `propagateAllMetadata`, giving us a metadata-preserving clone — without
  // this the multi-color preview collapses to a single material.
  return translate(cached, [0, 0, 0]);
}

export function setShellCache(key: string, shape: Shape3D): void {
  shellCache.set(key, shape);
}

/** Holed detachable-feet body, read as a metadata-preserving clone like getShellCache. */
export function getFeetHoledBodyCache(key: string): Shape3D | null {
  const cached = feetHoledBodyCache.get(key);
  if (cached === undefined) return null;
  return translate(cached, [0, 0, 0]);
}

export function setFeetHoledBodyCache(key: string, shape: Shape3D): void {
  feetHoledBodyCache.set(key, shape);
}

/**
 * Post-boolean body cache. Same metadata-preserving clone as `getShellCache`:
 * `translate([0,0,0])` carries the BASE/LIP/feature face-origin tags that a bare
 * `clone()` would drop (which would collapse the multi-color preview/export).
 * Returns null on miss. The cache owns the stored shape; callers own the clone.
 */
export function getBinBodyCache(key: string): Shape3D | null {
  const cached = binBodyCache.get(key);
  if (cached === undefined) return null;
  return translate(cached, [0, 0, 0]);
}

export function setBinBodyCache(key: string, shape: Shape3D): void {
  binBodyCache.set(key, shape);
}

/** Carved-socket cache, read as a metadata-preserving clone like getBinBodyCache. */
export function getCarvedSocketCache(key: string): Shape3D | null {
  const cached = carvedSocketCache.get(key);
  if (cached === undefined) return null;
  return translate(cached, [0, 0, 0]);
}

export function setCarvedSocketCache(key: string, shape: Shape3D): void {
  carvedSocketCache.set(key, shape);
}

/** Returns raw shape (no clone) — caller uses transformCopy which is non-destructive. */
export function getPatternTemplateCache(key: string): Shape3D | null {
  return patternTemplateCache?.key === key ? patternTemplateCache.shape : null;
}

export function setPatternTemplateCache(key: string, shape: Shape3D): void {
  if (patternTemplateCache && patternTemplateCache.shape !== shape) {
    patternTemplateCache.shape.delete();
  }
  patternTemplateCache = { key, shape };
}

export function getLastSolid(): Shape3D | null {
  return lastSolid;
}

let lastExportShellCount: number | null = null;

/**
 * Shells the last export body carried BEFORE `keepOuterShell` collapsed it to
 * one. A fuse that glued instead of unioned leaves extra shells here while the
 * shipped mesh stays watertight; this is the only place that count survives.
 */
export function getLastExportShellCount(): number | null {
  return lastExportShellCount;
}

export function setLastExportShellCount(count: number | null): void {
  lastExportShellCount = count;
}

/**
 * Whether the cached `lastSolid` was produced by a `forExport=true` pass.
 *
 * Distinguishes solids generated for export from solids left behind by a
 * preview pass. Preview passes run `mesh()` at coarse tolerances, which
 * attaches triangulation to the solid's faces. A subsequent `exportSTL()`
 * call can reuse that stale coarse triangulation instead of re-meshing at
 * export tolerance, causing intermittent STL write failures. Export paths
 * should check this predicate and regenerate when the cached solid is not
 * marked export-quality. See GH.
 */
export function isLastSolidExportQuality(): boolean {
  return lastSolid !== null && lastSolidIsExportQuality;
}

/**
 * Whether `lastSolid` can be exported as-is for `identity`.
 *
 * Export quality alone is NOT enough. A worker exports many different designs
 * in sequence during a whole-layout export, so a solid left behind by the
 * previous design is export-quality but is the wrong shape — that is how bins
 * shipped carrying their neighbour's geometry under the right filename
 * (GH). An unidentified solid (`null`) never qualifies, so any producer
 * that doesn't record what it built forces a regeneration rather than a guess.
 */
export function isLastSolidReusableFor(identity: string): boolean {
  return lastSolid !== null && lastSolidIsExportQuality && lastSolidIdentity === identity;
}

/**
 * Cache `shape` as the latest solid. `identity` is the fingerprint of the
 * params it was built from — omit it only when the producer genuinely cannot
 * say, which costs a regeneration on the next export rather than risking a
 * wrong one.
 */
export function setLastSolid(
  shape: Shape3D | null,
  isExportQuality = false,
  identity: string | null = null
): void {
  if (lastSolid && lastSolid !== shape) {
    // Defensive: the prior solid may already be disposed or in a corrupt
    // state (e.g. after an export retry path), in which case .delete()
    // can throw. We still want to null the pointer — leaking one WASM
    // handle on an error path is better than failing the retry.
    try {
      lastSolid.delete();
    } catch {
      // Swallow — the handle is unusable either way, and rethrowing would
      // block callers (notably exportBin's retry-after-failure path).
    }
  }
  lastSolid = shape;
  lastSolidIsExportQuality = shape !== null && isExportQuality;
  lastSolidIdentity = shape !== null ? identity : null;
}

export function getFeatureCache(feature: string, key: string): Shape3D | null {
  return cloneFromCache(getOrCreateFeatureCache(feature), key);
}

/** {@link getFeatureCache} through `translate([0,0,0])`, keeping face-origin tags. */
export function getFeatureCacheWithOrigins(feature: string, key: string): Shape3D | null {
  const cached = getOrCreateFeatureCache(feature).get(key);
  return cached === undefined ? null : translate(cached, [0, 0, 0]);
}

export function setFeatureCache(feature: string, key: string, shape: Shape3D): void {
  getOrCreateFeatureCache(feature).set(key, shape);
}

// Non-cloning probes for the generation cost estimator — it only needs to know
// whether a stage would be a cache hit, and the metadata-preserving clone in
// the getters is far too expensive for a prediction.

export function hasShellCache(key: string): boolean {
  return shellCache.get(key) !== undefined;
}

export function hasFeatureCache(feature: string, key: string): boolean {
  return getOrCreateFeatureCache(feature).get(key) !== undefined;
}

/** One step per keyed cache: every shape here but the last solid. */
function keyedCacheClears(): (() => void)[] {
  return [
    ...[...staticLruCaches, ...featureToolCaches.values(), ...shapeSetCaches.values()].map(
      (cache) => () => cache.dispose()
    ),
    clearSocketMeshCache,
    clearTextMetricsMemo,
    clearTextSolidCache,
    () => {
      const pattern = patternTemplateCache;
      patternTemplateCache = null;
      pattern?.shape.delete();
    },
  ];
}

/**
 * Drop what was built while a font was missing. Such a shape lacks its text, and
 * no cache key says so. The last solid stays alive, because an async export may
 * still read it between two awaits; it only stops being reusable.
 */
export function clearCachesForLateFont(): void {
  setLastSolid(lastSolid, false);
  runEach(keyedCacheClears());
}

/** Clear all shape caches, disposing WASM handles. Required when switching geometry kernels in tests. */
export function clearAllCaches(): void {
  runEach([
    ...keyedCacheClears(),
    () => {
      // Same defensive rationale as setLastSolid: the handle may be corrupt
      // (e.g. mid-retry teardown after an export failure). Always null the
      // pointer even if .delete() throws.
      const solid = lastSolid;
      lastSolid = null;
      lastSolidIsExportQuality = false;
      lastSolidIdentity = null;
      try {
        solid?.delete();
      } catch {
        // Swallow — leaking one WASM handle is better than leaving the
        // cache in an inconsistent state.
      }
    },
  ]);
}

/** Collect stats from all shape LRU caches. */
export function getAllShapeCacheStats(): CacheStats[] {
  return [
    ...staticLruCaches.map((cache) => cache.getStats()),
    ...[...featureToolCaches.values()].map((cache) => cache.getStats()),
    ...[...shapeSetCaches.values()].map((cache) => cache.getStats()),
    getTextSolidCacheStats(),
  ];
}

/** Reset stats counters on all shape LRU caches. */
export function resetAllShapeCacheStats(): void {
  for (const cache of staticLruCaches) {
    cache.resetStats();
  }
  for (const cache of featureToolCaches.values()) {
    cache.resetStats();
  }
  for (const cache of shapeSetCaches.values()) {
    cache.resetStats();
  }
  resetTextSolidCacheStats();
}
