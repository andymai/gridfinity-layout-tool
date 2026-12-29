/**
 * Resolve the REAL generated 3D mesh for layout bins linked to saved designs,
 * so the layout preview can show each bin's actual interior (inserts, cutouts,
 * imported STL geometry) instead of a stylized open box.
 *
 * Resolution per design kind:
 * - `importedMesh`: the stored GMA1 asset IS the geometry — decoded on the
 *   main thread and re-framed to the preview convention (XY-centered, Z=0
 *   bottom), exactly like the worker's `importedMeshItem.generate`.
 * - `assembly`: generated through the item bridge (`generateItemImmediate`),
 *   content-addressed into the same cross-session mesh cache.
 * - `bin` (params): the cross-session IndexedDB mesh cache is tried first
 *   (`meshPersistence`, keyed by params hash + active kernel — instant for any
 *   design the user has opened); on a miss the mesh is generated via
 *   the shared generation bridge and persisted back for next time.
 *
 * Designs are looked up one at a time and then built one at a time, the lowest
 * time limit first. Results are cached module-wide keyed by design
 * id + updatedAt, so design edits invalidate stale meshes. Failures cache as
 * null — bins fall back to the stylized box (+ divider) rendering.
 *
 * Export prints a placement's resolved overhang IN PLACE OF the design's own,
 * so a bin whose placement resolves one gets a variant of the design built with
 * it. Every other bin shares the design's single mesh.
 *
 * A labeled bin whose design takes its layout label as the tab caption
 * (`withPlacedTabCaption`) gets its own variant as well. Whether a design takes
 * one is only known once its params load, so such a bin shows the design's
 * mesh until its captioned one is built.
 */

import { useEffect, useMemo, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import type { Bin, BinId, DesignId, OverhangConfig, SlantConfig } from '@/core/types';
import type { BinParams } from '@/shared/types/bin';
import { isOk } from '@/core/result';
import {
  buildInBackground,
  loadDesign,
  toBuildable,
  useCustomBins,
  type SavedDesign,
} from '@/features/bin-designer';
import { decodeMeshData } from '@/shared/generation/meshAsset';
import { holderMeshHashes, resolveMeshAsset } from '@/shared/generation/meshRefs';
import { subscribeMeshFileArrivals } from '@/shared/generation/meshStore';
import {
  binMeshCacheKey,
  itemMeshCacheKey,
  loadPersistedBinMesh,
  savePersistedBinMesh,
} from '@/shared/generation/meshPersistence';
import {
  computeGenerationTimeoutMs,
  computeItemTimeoutMs,
  getActiveKernel,
} from '@/shared/generation/bridge';
import type { GenerationBridge } from '@/shared/generation/bridge';
import { withSocketNozzle } from '@/shared/generation/socketNozzle';
import {
  layoutUnitsKey,
  unitsForPlacement,
  withLayoutUnits,
} from '@/shared/generation/layoutUnits';
import type { LayoutUnits } from '@/shared/generation/layoutUnits';
import { useLayoutUnits } from '@/shared/hooks/useLayoutUnits';
import { pairPartner } from '@/shared/utils/binPairs';
import { resolveBinOverhang } from '@/shared/utils/drawerMargin';
import { overhangInDesign, placedSideInDesign } from '@/shared/utils/placementTurn';
import {
  placementCaption,
  takesPlacedTabCaption,
  withPlacedTabCaption,
} from '@/shared/utils/placedCaption';
import { normalizeSlant } from '@/shared/utils/slantPlan';
import { withSyncedWallDraft } from '@/shared/utils/wallDraft';
import { useSettingsStore } from '@/core/store';
import { useLayoutStore } from '@/core/store/layout';
import type { MeshData } from '@/shared/types/generation';
import type { GridfinityItem } from '@/shared/types/item';

/** A resolved design mesh ready for layout preview rendering. */
export interface LinkedDesignMesh {
  /** Stable identity for geometry caching (designId:updatedAt). */
  readonly sig: string;
  /** Preview-convention mesh: mm units, XY-centered on origin, Z=0 bottom. */
  readonly mesh: MeshData;
  /** Design footprint in grid units — detects rotated (w↔d) placement. */
  readonly width: number;
  readonly depth: number;
  /** The units that it was built in. Parametric bins only. */
  readonly units?: LayoutUnits;
}

// Module-level cache shared across preview mounts. null = unsupported kind,
// decode/generation failure, or deleted design payload.
const meshCache = new Map<string, LinkedDesignMesh | null>();
/** Bound on entries no mounted preview is using. @internal, exported for tests. */
export const MAX_CACHE_ENTRIES = 32;
// Keys a mounted preview is showing, refcounted across mounts. They are never
// evicted: the loading effect only re-runs when the requested set changes, so
// an entry evicted under a mounted preview would leave its bins as plain boxes
// until something unrelated changed.
const pinnedKeys = new Map<string, number>();
// Every waiter is called when its key settles, including one registered by a
// later mount: an effect that finds its key already in flight would otherwise
// never hear back, since the effect that started it was cleaned up.
const inFlight = new Map<string, Set<() => void>>();

// Sequential lookup queue: one design at a time, up to its build. No lookup waits
// for a build, so a stored mesh shows at once.
let resolveChain: Promise<void> = Promise.resolve();

// One build at a time, because the worker is single-flight.
let buildChain: Promise<void> = Promise.resolve();
const waitingBuilds: { readonly limitMs: number; readonly start: (end: () => void) => void }[] = [];

/** Resolves with the call that ends the turn. The lowest time limit goes first. */
function buildTurn(limitMs: number): Promise<() => void> {
  return new Promise((start) => {
    waitingBuilds.push({ limitMs, start });
    waitingBuilds.sort((a, b) => a.limitMs - b.limitMs);
    buildChain = buildChain.then(async () => {
      // A design that is still being looked up can have a lower limit.
      await resolveChain;
      const next = waitingBuilds.shift();
      if (next) await new Promise<void>((end) => next.start(end));
    });
  });
}

// An entry built while a mesh file was not on this device (its pocket uncut,
// or no mesh at all) is shown but never final. It waits on those files; when
// one arrives the entry turns stale and mounted previews resolve it again,
// showing the old entry until the new one lands.
const waitingKeys = new Map<string, ReadonlySet<string>>();
const staleKeys = new Set<string>();
const staleListeners = new Set<() => void>();
let stopHearingArrivals: (() => void) | null = null;
// Files that arrived during each resolution in progress: one it found missing
// can land before its entry starts waiting, and would otherwise go unheard.
const arrivedWhileResolving = new Set<Set<string>>();

// Request keys whose design takes a labeled placement's layout label as its tab
// caption, per design and only for its current save. Kept apart from the mesh
// cache because a captioned variant still needs the answer once the plain mesh
// it was learned from has been evicted.
const tabCaptionKeys = new Map<DesignId, { readonly updatedAt: string; keys: Set<string> }>();
const tabCaptionListeners = new Set<() => void>();

function noteTabCaption(request: MeshRequest, key: string): void {
  const known = tabCaptionKeys.get(request.id);
  // The build of an older save can end after a newer save came from the storage.
  if (known?.updatedAt !== request.updatedAt || known.keys.has(key)) return;
  known.keys.add(key);
  for (const listener of tabCaptionListeners) listener();
}

function markStale(keys: readonly string[]): void {
  if (keys.length === 0) return;
  for (const key of keys) {
    waitingKeys.delete(key);
    staleKeys.add(key);
  }
  for (const listener of staleListeners) listener();
}

function onMeshFileArrived(hash: string): void {
  for (const arrived of arrivedWhileResolving) arrived.add(hash);
  const staled: string[] = [];
  for (const [key, hashes] of waitingKeys) if (hashes.has(hash)) staled.push(key);
  markStale(staled);
}

/** Reset module state. @internal — for tests only. */
export function clearLinkedDesignMeshCache(): void {
  meshCache.clear();
  inFlight.clear();
  pinnedKeys.clear();
  waitingKeys.clear();
  staleKeys.clear();
  tabCaptionKeys.clear();
  stopHearingArrivals?.();
  stopHearingArrivals = null;
  arrivedWhileResolving.clear();
  resolveChain = Promise.resolve();
  buildChain = Promise.resolve();
  waitingBuilds.length = 0;
}

function pinKey(key: string): void {
  pinnedKeys.set(key, (pinnedKeys.get(key) ?? 0) + 1);
}

function unpinKey(key: string): void {
  const count = pinnedKeys.get(key) ?? 0;
  if (count <= 1) pinnedKeys.delete(key);
  else pinnedKeys.set(key, count - 1);
}

// Evict least-recently-used unpinned entries until at most `limit` remain.
// Pinned entries sit outside the bound, so the cache grows to hold whatever
// the mounted previews show.
function evictUnpinned(limit: number): void {
  let unpinned = 0;
  for (const key of meshCache.keys()) if (!pinnedKeys.has(key)) unpinned++;
  for (const key of meshCache.keys()) {
    if (unpinned <= limit) return;
    if (pinnedKeys.has(key)) continue;
    meshCache.delete(key);
    waitingKeys.delete(key);
    staleKeys.delete(key);
    unpinned--;
  }
}

let trimScheduled = false;

// Deferred past the effect cleanup and setup React runs back to back, so a
// requests update re-pins the meshes it still shows before anything unpinned
// is trimmed, instead of evicting and reloading them.
function scheduleTrim(): void {
  if (trimScheduled) return;
  trimScheduled = true;
  queueMicrotask(() => {
    trimScheduled = false;
    evictUnpinned(MAX_CACHE_ENTRIES);
  });
}

// Recency is refreshed on read by getCachedMesh (matches designGeometryCache's
// LRU policy).
function setCachedMesh(
  key: string,
  entry: LinkedDesignMesh | null,
  waitingFor: readonly string[] = []
): void {
  meshCache.delete(key);
  evictUnpinned(pinnedKeys.has(key) ? MAX_CACHE_ENTRIES : MAX_CACHE_ENTRIES - 1);
  meshCache.set(key, entry);
  staleKeys.delete(key);
  if (waitingFor.length === 0) {
    waitingKeys.delete(key);
    return;
  }
  waitingKeys.set(key, new Set(waitingFor));
}

// Read a cached entry (including a cached null miss), promoting it to
// most-recently-used. Returns undefined when the key is absent.
function getCachedMesh(key: string): LinkedDesignMesh | null | undefined {
  if (!meshCache.has(key)) return undefined;
  const entry = meshCache.get(key) ?? null;
  meshCache.delete(key);
  meshCache.set(key, entry);
  return entry;
}

/** Re-frame a stored imported mesh (bbox min at origin) to XY-centered. */
function centerImportedVertices(
  positions: Float32Array,
  sizeX: number,
  sizeY: number
): Float32Array {
  const centered = new Float32Array(positions.length);
  const dx = sizeX / 2;
  const dy = sizeY / 2;
  for (let i = 0; i < positions.length; i += 3) {
    centered[i] = positions[i] - dx;
    centered[i + 1] = positions[i + 1] - dy;
    centered[i + 2] = positions[i + 2];
  }
  return centered;
}

/**
 * Drop label-plate buffers, which are a bin-designer preview affordance.
 *
 * Returns the mesh unchanged when there are none, so the common path keeps its
 * identity instead of allocating a wrapper on every resolve.
 */
function stripLabelPlates(mesh: MeshData): MeshData {
  if (!mesh.labelPlates) return mesh;
  const { labelPlates: _plates, ...rest } = mesh;
  void _plates;
  return rest;
}

interface MeshRequest {
  readonly id: DesignId;
  readonly updatedAt: string;
  /** The placement's overhang, on the design's sides, built in place of the design's own. */
  readonly overhang?: OverhangConfig;
  /**
   * A placed slant, in the design's frame, built in place of the design's own;
   * null builds the design upright.
   */
  readonly slant?: SlantConfig | null;
  readonly caption?: string;
  /** The layout's units in the design's frame. */
  readonly units: LayoutUnits;
}

type MeshBuild = (bridge: GenerationBridge) => Promise<LinkedDesignMesh | null>;

function asBuilt(design: SavedDesign): SavedDesign | null {
  if (design.structure || !design.params) return design;
  const params = toBuildable(design.params);
  return params && { ...design, params };
}

function previewParams(params: BinParams, request: MeshRequest, nozzleSizeMm: number): BinParams {
  // In the order of the export (`placedBinExport`), as a draft's flare follows
  // from the wall that the layout's units give the design.
  const layoutParams = withLayoutUnits(params, request.units);
  const extended = request.overhang
    ? { ...layoutParams, overhang: request.overhang }
    : layoutParams;
  // The placed slant replaces the design's, and the lip goes with it.
  const slanted =
    request.slant === undefined
      ? extended
      : normalizeSlant({ ...extended, slant: request.slant ?? undefined });

  // Nozzle-merged (transient) so a socket bin's pocket matches the live print
  // setting and shares the same cache key the designer preview persists under.
  const genParams = withSocketNozzle(withSyncedWallDraft(slanted), nozzleSizeMm);
  return request.caption === undefined
    ? genParams
    : withPlacedTabCaption(genParams, request.caption);
}

/**
 * `waitingFor` collects the mesh files a result was built without, which makes
 * the result provisional. Undefined means that `inTurn` dropped the build.
 */
async function resolveDesignMesh(
  design: SavedDesign,
  sig: string,
  request: MeshRequest,
  nozzleSizeMm: number,
  waitingFor: string[],
  inTurn: (limitMs: number, build: MeshBuild) => Promise<LinkedDesignMesh | null | undefined>
): Promise<LinkedDesignMesh | null | undefined> {
  const structure = design.structure;
  if (structure?.kind === 'importedMesh' && design.envelope) {
    const asset = await resolveMeshAsset(structure.asset);
    if (!asset) {
      waitingFor.push(...holderMeshHashes(design));
      return null;
    }
    const decoded = await decodeMeshData(asset.data, asset.triangleCount);
    if (!isOk(decoded)) return null;
    const { positions, indices } = decoded.value;
    const mesh: MeshData = {
      vertices: centerImportedVertices(
        positions,
        structure.asset.sizeMm.x,
        structure.asset.sizeMm.y
      ),
      // Empty normals/edges — the geometry builder computes creased normals.
      normals: new Float32Array(0),
      indices,
      edgeVertices: new Float32Array(0),
      triangleCount: indices.length / 3,
    };
    return { sig, mesh, width: design.envelope.width, depth: design.envelope.depth };
  }

  if (structure?.kind === 'assembly' && design.envelope) {
    const item: GridfinityItem = { envelope: design.envelope, structure };
    // Content-addressed like the bin path, so a returning user's drawer shows
    // the holder instantly without a worker round-trip.
    const persistKey = itemMeshCacheKey(item, getActiveKernel());
    const persisted = await loadPersistedBinMesh(persistKey, 'item');
    if (persisted) {
      return { sig, mesh: persisted, width: design.envelope.width, depth: design.envelope.depth };
    }
    const { width, depth } = design.envelope;
    return inTurn(computeItemTimeoutMs(item), async (bridge) => {
      const result = await bridge.generateItemImmediate(item);
      if (result.mesh.vertices.length === 0) return null;
      const mesh = stripLabelPlates(result.mesh);
      savePersistedBinMesh(persistKey, mesh);
      return { sig, mesh, width, depth };
    });
  }

  const params = design.params;
  if (!params) return null;
  const genParams = previewParams(params, request, nozzleSizeMm);
  // Kernel-namespaced: this reader returns a hit and stops, with no regeneration
  // behind it, so a cross-engine hit would survive until LRU eviction.
  const persistKey = binMeshCacheKey(genParams, getActiveKernel());
  const placedFacts = {
    width: params.width,
    depth: params.depth,
    units: request.units,
  };
  const persisted = await loadPersistedBinMesh(persistKey);
  if (persisted) {
    return { sig, mesh: persisted, ...placedFacts };
  }

  // Cold path: generate the exact preview mesh in the worker (same flow as
  // background thumbnail regeneration) and persist it for future sessions.
  return inTurn(computeGenerationTimeoutMs(genParams), async (bridge) => {
    const result = await bridge.generateImmediate(genParams);
    if (result.mesh.vertices.length === 0) return null;
    // Label plates are a bin-designer preview affordance and are not requested
    // here, but the bridge's params cache is shared across callers — so a
    // designer result could alias in. Strip them rather than bake plate buffers
    // into every cross-session cache entry.
    const mesh = stripLabelPlates(result.mesh);
    if (result.meshesPending) waitingFor.push(...holderMeshHashes(design));
    else savePersistedBinMesh(persistKey, mesh);
    return { sig, mesh, ...placedFacts };
  });
}

function enqueueResolve(
  request: MeshRequest,
  key: string,
  nozzleSizeMm: number,
  onSettled: () => void
): void {
  const waiters = inFlight.get(key);
  if (waiters) {
    waiters.add(onSettled);
    return;
  }
  inFlight.set(key, new Set([onSettled]));
  if (tabCaptionKeys.get(request.id)?.updatedAt !== request.updatedAt) {
    tabCaptionKeys.set(request.id, { updatedAt: request.updatedAt, keys: new Set() });
  }
  const resolve = async (lookedUp: () => void): Promise<void> => {
    stopHearingArrivals ??= subscribeMeshFileArrivals(onMeshFileArrived);
    const arrived = new Set<string>();
    arrivedWhileResolving.add(arrived);
    let missedArrival = false;
    let takesCaption = false;
    let dropped = false;
    let endTurn = (): void => undefined;
    try {
      // The inspector rewrites a bin's label on every keystroke, and typing a
      // drawer margin moves each bin along it, so most of these variants have
      // no viewer left by the time their turn comes.
      const oneOfMany = request.caption !== undefined || request.overhang !== undefined;
      const wanted = (): boolean => !oneOfMany || pinnedKeys.has(key);
      if (!wanted()) return;
      const inTurn = async (limitMs: number, build: MeshBuild) => {
        lookedUp();
        endTurn = await buildTurn(limitMs);
        return wanted() ? buildInBackground(wanted, build) : undefined;
      };
      const designResult = await loadDesign(request.id);
      const waitingFor: string[] = [];
      const design = isOk(designResult) ? asBuilt(designResult.value) : null;
      const entry = design
        ? await resolveDesignMesh(design, key, request, nozzleSizeMm, waitingFor, inTurn)
        : null;
      dropped = entry === undefined;
      if (entry === undefined) return;
      setCachedMesh(key, entry, waitingFor);
      missedArrival = waitingFor.some((hash) => arrived.has(hash));
      const params = design?.params;
      takesCaption =
        request.caption === undefined &&
        params !== undefined &&
        takesPlacedTabCaption(previewParams(params, request, nozzleSizeMm));
    } catch {
      // Worker init/generation failure — cache the miss so we don't retry
      // every render; a design re-save (new updatedAt) retries naturally.
      setCachedMesh(key, null);
    } finally {
      arrivedWhileResolving.delete(arrived);
      endTurn();
      lookedUp();
      const settled = inFlight.get(key);
      inFlight.delete(key);
      for (const waiter of settled ?? []) waiter();
      // A preview that still shows a dropped mesh asks for it again.
      if (missedArrival || (dropped && pinnedKeys.has(key))) markStale([key]);
      // After the plain mesh is cached, so a bin moving to its captioned
      // variant can show this one while that builds.
      if (takesCaption) noteTabCaption(request, key);
    }
  };
  resolveChain = resolveChain.then(() => new Promise((lookedUp) => void resolve(lookedUp)));
}

/**
 * Resolve the real design mesh for every linked bin. Returns a map keyed by
 * bin id; bins whose mesh is still loading (or unresolvable) are absent and
 * keep the stylized box rendering. Bins sharing a mesh share the same entry.
 */
export function useLinkedDesignMeshes(bins: Bin[]): Map<BinId, LinkedDesignMesh> {
  const registry = useCustomBins();
  const [loadTick, setLoadTick] = useState(0);
  const [staleTick, setStaleTick] = useState(0);
  useEffect(() => {
    const onStale = (): void => setStaleTick((tick) => tick + 1);
    staleListeners.add(onStale);
    return () => {
      staleListeners.delete(onStale);
    };
  }, []);
  const [captionTick, setCaptionTick] = useState(0);
  useEffect(() => {
    const onCaption = (): void => setCaptionTick((tick) => tick + 1);
    tabCaptionListeners.add(onCaption);
    return () => {
      tabCaptionListeners.delete(onCaption);
    };
  }, []);
  // Part of the cache key so a nozzle change re-resolves socket-bin meshes at the
  // new pocket clearance. Non-socket designs re-resolve too but hit the persisted
  // mesh cache (their key is nozzle-invariant), so it stays cheap.
  const nozzleSizeMm = useSettingsStore((state) => state.settings.printSettings.nozzleSizeMm);
  const { drawer, baseplateParams } = useLayoutStore(
    useShallow((state) => ({
      drawer: state.layout.drawer,
      baseplateParams: state.layout.baseplateParams,
    }))
  );
  const units = useLayoutUnits();

  const { requests, keyByBin, fallbackByBin } = useMemo(() => {
    // captionTick re-runs this memo when a design turns out to take captions.
    void captionTick;
    const registryById = new Map(registry.map((ref) => [ref.id, ref]));
    const requests = new Map<string, MeshRequest>();
    const keyByBin = new Map<BinId, string>();
    // The plain mesh a captioned bin shows until its own is built.
    const fallbackByBin = new Map<BinId, string>();
    for (const bin of bins) {
      if (bin.linkedDesignId === undefined) continue;
      const ref = registryById.get(bin.linkedDesignId);
      if (!ref) continue;
      const parametric = ref.kind === undefined || ref.kind === 'bin';
      // A rest comes out of its block's mesh, so it is built the way the block stands.
      const block = bin.pairRole === 'rest' ? pairPartner(bin, bins) : undefined;
      const stands = block ?? bin;
      const placedOverhang = parametric
        ? resolveBinOverhang(stands, { drawer, baseplateParams, ...units }, ref.kind)
        : null;
      const overhang = placedOverhang ? overhangInDesign(placedOverhang, stands, ref) : undefined;
      // As the export builds it: an overhang of the placement's own keeps the
      // bin upright, even a design that leans, and a placed slant faces the
      // drawer, so a turned placement builds it turned back.
      let slant: SlantConfig | null | undefined;
      if (overhang) {
        slant = ref.slant?.config ? null : undefined;
      } else if (parametric && bin.slant) {
        slant = { ...bin.slant, side: placedSideInDesign(bin.slant.side, bin, ref) };
      }
      const placedUnits = unitsForPlacement(units, stands, ref);
      // Quantize the nozzle so float noise (e.g. 0.6000000000000001) can't
      // fragment the cache key into avoidable misses.
      const key = `${ref.id}:${ref.updatedAt}:n${nozzleSizeMm.toFixed(3)}${
        // Only a parametric bin is rebuilt in the layout's units.
        parametric ? `:${layoutUnitsKey(placedUnits)}` : ''
      }${overhang ? `:overhang${JSON.stringify(overhang)}` : ''}${
        slant === null
          ? ':upright'
          : slant
            ? `:slant${slant.angleDeg}${slant.side}${slant.endSupport ? 's' : ''}`
            : ''
      }`;
      const request: MeshRequest = {
        id: ref.id,
        updatedAt: ref.updatedAt,
        ...(overhang ? { overhang } : {}),
        units: placedUnits,
        ...(slant !== undefined ? { slant } : {}),
      };
      const caption =
        tabCaptionKeys.get(ref.id)?.keys.has(key) === true ? placementCaption(bin.label) : null;
      if (caption === null) {
        keyByBin.set(bin.id, key);
        if (!requests.has(key)) requests.set(key, request);
        continue;
      }
      const captionKey = `${key}:caption${JSON.stringify(caption)}`;
      keyByBin.set(bin.id, captionKey);
      fallbackByBin.set(bin.id, key);
      if (!requests.has(captionKey)) requests.set(captionKey, { ...request, caption });
    }
    return { requests, keyByBin, fallbackByBin };
  }, [bins, registry, nozzleSizeMm, units, drawer, baseplateParams, captionTick]);

  useEffect(() => {
    let cancelled = false;
    const onSettled = (): void => {
      if (!cancelled) setLoadTick((tick) => tick + 1);
    };
    // Pinned for as long as this preview shows them, including the plain mesh a
    // captioned bin shows until its own is built. The has-check below still
    // reloads any evicted before this effect ran, between render and commit.
    const shown = [...requests.keys(), ...fallbackByBin.values()];
    for (const key of shown) pinKey(key);
    for (const [key, request] of requests) {
      if (!meshCache.has(key) || staleKeys.has(key))
        enqueueResolve(request, key, nozzleSizeMm, onSettled);
    }
    return () => {
      cancelled = true;
      for (const key of shown) unpinKey(key);
      scheduleTrim();
    };
  }, [requests, fallbackByBin, nozzleSizeMm, staleTick]);

  return useMemo(() => {
    // loadTick re-runs this memo when async resolutions land in the cache
    void loadTick;
    const byKey = new Map<string, LinkedDesignMesh | null>();
    const cached = (key: string): LinkedDesignMesh | null => {
      let entry = byKey.get(key);
      if (entry === undefined) {
        entry = getCachedMesh(key) ?? null;
        byKey.set(key, entry);
      }
      return entry;
    };
    const meshes = new Map<BinId, LinkedDesignMesh>();
    for (const [id, key] of keyByBin) {
      const fallback = fallbackByBin.get(id);
      const entry = cached(key) ?? (fallback === undefined ? null : cached(fallback));
      if (entry) meshes.set(id, entry);
    }
    return meshes;
  }, [keyByBin, fallbackByBin, loadTick]);
}
