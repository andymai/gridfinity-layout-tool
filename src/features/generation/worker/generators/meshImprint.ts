/**
 * Mesh imprint subtraction — carves imported STL tools into the tessellated
 * bin as contoured pockets (true shadow-board imprints).
 *
 * Runs AFTER tessellation in the mesh domain via raw manifold-3d, because an
 * arbitrary triangle mesh can't enter the BREP boolean path. One code path
 * covers draft preview, exact preview, single-piece export, and split pieces
 * — they all end as indexed mesh arrays.
 *
 * The generation pipeline is synchronous, but module load + asset decode are
 * async, so callers await {@link prepareMeshImprints} in the (async) worker
 * handlers first; the pipeline stage then runs on the prepared cache.
 *
 * Face provenance: the bin's `faceGroups` tag ranges are encoded as Manifold
 * mesh runs (`reserveIDs`/`runOriginalID`), which survive the boolean, so
 * feature-color tags carry through and tool-carved faces are identifiable.
 */

import { openSideChannels } from '@/shared/utils/cutoutOpenSides';
import type { OpenSideChannel } from '@/shared/utils/cutoutOpenSides';
import type { Manifold, ManifoldToplevel } from 'manifold-3d';
import type { BinParams } from '@/shared/types/bin';
import {
  hasMeshImprints,
  visibleMeshImprintCutouts as visibleMeshCutouts,
} from '@/shared/generation/meshAsset';
import { meshAssetOutlines } from '@/shared/generation/meshOutlines';
import { isOk } from '@/core/result';
import { expandCutoutArray } from '@/shared/utils/cutoutArray';
import { withSeatedPockets } from '@/shared/utils/cutoutDepth';
import {
  cutoutColorTag,
  cutoutUnitKey,
  enumerateCutoutColorUnits,
} from '@/shared/generation/cutoutColorUnits';
import type { FaceGroupData, MeshData } from '../../bridge/types';
import type { BinDimensions } from './pipeline/types';
import { creaseEdges } from './utils/creaseEdges';
import { getLoadedManifoldModule, getManifoldModule } from '../manifoldRuntime';
import { decodeMeshEntry, meshEntryKey, meshRequestsInProgress } from '../meshFiles';
import {
  frameFromDimensions,
  instanceBounds,
  boundsOverlap,
  buildInstanceTool,
  buildChannelTool,
  channelBounds,
} from './meshImprintTools';
import { minTopShoulder } from '@/shared/generation/meshSection';
import type { PreparedTool, ImprintFrame, Bounds2D } from './meshImprintTools';
import { arraysFromManifold, manifoldFromArrays, type TaggedArrays } from './manifoldArrays';

/** Prepared tool manifolds kept across designs, keyed by `meshEntryKey`. */
const MAX_PREPARED_TOOLS = 16;

const preparedTools = new Map<string, PreparedTool>();
let activeModule: ManifoldToplevel | null = null;

/**
 * Re-exported rather than defined here: the export UI has to disable STEP on
 * exactly the condition `binExporter` throws on, and it cannot import this
 * module (manifold-3d, WASM). See `meshAsset.visibleMeshImprintCutouts`.
 */
export { hasMeshImprints };

function disposeTool(tool: PreparedTool | undefined): void {
  if (!tool) return;
  tool.manifold?.delete();
  for (const dilated of tool.dilations.values()) dilated.delete();
  tool.dilations.clear();
  for (const swept of tool.sweeps.values()) swept.delete();
  tool.sweeps.clear();
}

/**
 * Drop the oldest tools `needed` does not name until at most `limit` remain.
 * Waits while another request is in progress: it may have prepared tools this
 * design does not name and not yet cut with them, and it never prepares again.
 */
function trimPreparedTools(needed: ReadonlySet<string>, limit: number): void {
  if (meshRequestsInProgress() > 1) return;
  for (const key of preparedTools.keys()) {
    if (preparedTools.size <= limit) return;
    if (needed.has(key)) continue;
    disposeTool(preparedTools.get(key));
    preparedTools.delete(key);
  }
}

export function clearMeshImprintCache(): void {
  for (const tool of preparedTools.values()) disposeTool(tool);
  preparedTools.clear();
}

/**
 * Async pre-pass: ensure the manifold module is loaded and every referenced
 * mesh asset is decoded into a cached `Manifold`. Must run before the
 * synchronous pipeline stage; a design without mesh imprints returns
 * immediately. A ref whose file has not reached this worker is skipped, and
 * the imprint stage leaves its pocket uncut.
 */
export async function prepareMeshImprints(
  params: BinParams,
  moduleOverride?: ManifoldToplevel
): Promise<void> {
  const cutouts = visibleMeshCutouts(params);
  // A design can hold more meshes than the cache keeps across designs. Evicting
  // one of its own would cut that imprint as a flat outline prism and rebuild
  // its clearance on every regeneration, so the cache grows to fit the design
  // and shrinks back once a smaller one is prepared.
  const needed = new Set<string>();
  for (const cutout of cutouts) {
    const asset = params.meshAssets?.[cutout.meshId ?? ''];
    if (asset) needed.add(meshEntryKey(asset));
  }
  const keep = Math.max(MAX_PREPARED_TOOLS, needed.size);
  trimPreparedTools(needed, keep);
  if (cutouts.length === 0) return;
  const module = moduleOverride ?? (await getManifoldModule());
  activeModule = module;

  for (const cutout of cutouts) {
    const asset = params.meshAssets?.[cutout.meshId ?? ''];
    if (!asset) continue;
    const key = meshEntryKey(asset);
    if (preparedTools.has(key)) continue;

    let manifold: Manifold | null = null;
    let topShoulder = 0;
    const decoded = await decodeMeshEntry(asset);
    if (decoded === null) continue;
    if (isOk(decoded)) {
      // Compute the shoulder first (pure JS): a throw here then can't strand an
      // already-allocated WASM manifold.
      topShoulder = minTopShoulder(decoded.value.positions, decoded.value.indices);
      try {
        const mesh = new module.Mesh({
          numProp: 3,
          vertProperties: decoded.value.positions,
          triVerts: decoded.value.indices,
        });
        mesh.merge();
        manifold = new module.Manifold(mesh);
      } catch {
        manifold = null;
      }
    }

    trimPreparedTools(needed, keep - 1);
    preparedTools.set(key, { manifold, topShoulder, dilations: new Map(), sweeps: new Map() });
  }
}

// ── Core ─────────────────────────────────────────────────────────────────────

export interface ImprintOptions {
  /**
   * Keep every connected component of the result instead of the largest one.
   * For a mesh that is legitimately many solids, such as the deferred socket
   * base (one unwelded foot per grid cell), keep-largest would delete all
   * but one foot.
   */
  readonly keepAllComponents?: boolean;
}

type ImprintDims = Pick<
  BinDimensions,
  | 'innerW'
  | 'innerD'
  | 'wallHeight'
  | 'innerOffsetX'
  | 'innerOffsetY'
  | 'baseOffsetZ'
  | 'solid'
  | 'wallTopZ'
>;

/**
 * True when some visible imprint's pocket floor lies below the body, inside
 * the deferred socket base. The cut depth is measured from the fill surface
 * and clamps at the absolute bottom (see `buildInstanceTool`).
 */
export function meshImprintsReachBase(params: BinParams, dims: ImprintDims): boolean {
  const { solidTopZ } = frameFromDimensions(params, dims);
  return visibleMeshCutouts(params).some((c) => solidTopZ - c.cutDepth < dims.baseOffsetZ);
}

/**
 * Subtract every visible mesh imprint from an indexed mesh. Returns null when
 * nothing was subtracted (no applicable cutouts, module unavailable, or the
 * input mesh could not enter Manifold) — callers keep the original arrays.
 */
export function imprintArrays(
  positions: Float32Array,
  indices: Uint32Array,
  faceGroups: readonly FaceGroupData[] | undefined,
  design: BinParams,
  frame: ImprintFrame,
  clip?: Bounds2D,
  options: ImprintOptions = {}
): TaggedArrays | null {
  const params = withSeatedPockets(design);
  const cutouts = visibleMeshCutouts(params);
  if (cutouts.length === 0) return null;
  const module = activeModule ?? getLoadedManifoldModule();
  if (!module) return null;

  // Cavity color: the same tag contract as 2D cutouts. Ordinals come from the
  // FULL cutout list (matching the paint layer and cutoutBuilder).
  const colorOrdinal = new Map(enumerateCutoutColorUnits(params.cutouts).map((u, i) => [u.key, i]));
  // Planned once for the design: the same channels the lip plan and the
  // overlay read, of which only the mesh imprints' are cut here.
  const channelsByOwner = new Map<string, OpenSideChannel[]>();
  for (const ch of openSideChannels(params)) {
    const list = channelsByOwner.get(ch.ownerId);
    if (list) list.push(ch);
    else channelsByOwner.set(ch.ownerId, [ch]);
  }

  const tools: Manifold[] = [];
  /** Provenance id → face tag for tool-carved cavity faces. */
  const toolIdToTag = new Map<number, number>();
  const disposals: Manifold[] = [];
  try {
    for (const cutout of cutouts) {
      const asset = params.meshAssets?.[cutout.meshId ?? ''];
      const outlines = meshAssetOutlines(asset);
      if (!asset || !outlines) continue;
      const prepared = preparedTools.get(meshEntryKey(asset));
      const silhouette = { sizeMm: asset.sizeMm, outlines };
      const cutoutParts: Manifold[] = [];
      for (const instance of expandCutoutArray(cutout)) {
        if (clip && !boundsOverlap(instanceBounds(instance, frame), clip)) continue;
        const placed = buildInstanceTool(module, prepared, silhouette, instance, frame);
        if (placed) cutoutParts.push(placed);
      }
      for (const ch of channelsByOwner.get(cutout.id) ?? []) {
        if (clip && !boundsOverlap(channelBounds(ch, frame), clip)) continue;
        const placed = buildChannelTool(module, ch, frame);
        if (placed) cutoutParts.push(placed);
      }
      if (cutoutParts.length === 0) continue;
      disposals.push(...cutoutParts);
      // One fresh provenance id per colorable unit: faces the boolean keeps
      // from this cutout's tools resolve to its cavity color tag.
      const unionAll =
        cutoutParts.length === 1 ? cutoutParts[0] : module.Manifold.union(cutoutParts);
      if (cutoutParts.length > 1) disposals.push(unionAll);
      const stamped = unionAll.asOriginal();
      disposals.push(stamped);
      toolIdToTag.set(
        stamped.originalID(),
        cutoutColorTag(colorOrdinal.get(cutoutUnitKey(cutout)) ?? 0)
      );
      tools.push(stamped);
    }
    if (tools.length === 0) return null;

    const bin = manifoldFromArrays(module, positions, indices, faceGroups);
    if (!bin) {
      // The tessellated bin isn't watertight at Manifold's tolerance — skip
      // the imprint rather than produce a broken mesh or a blank preview.
      console.warn('meshImprint: bin mesh is not manifold, skipping imprint subtraction');
      return null;
    }
    const { manifold: binManifold, idToTag } = bin;
    disposals.push(binManifold);

    const toolUnion = tools.length === 1 ? tools[0] : module.Manifold.union(tools);
    if (tools.length > 1) disposals.push(toolUnion);
    const result = binManifold.subtract(toolUnion);
    disposals.push(result);

    // Never emit a floating island: if a pathological tool stranded a
    // disconnected piece the shoulder fill missed, keep only the largest
    // component. decompose carries provenance runs through, so tags survive.
    let solid = result;
    const components = options.keepAllComponents ? [] : result.decompose();
    if (components.length > 1) {
      components.forEach((c) => disposals.push(c));
      solid = components.reduce((largest, c) => (c.volume() > largest.volume() ? c : largest));
    } else {
      components.forEach((c) => c.delete());
    }

    return arraysFromManifold(solid, idToTag && ((id) => idToTag.get(id) ?? toolIdToTag.get(id)));
  } finally {
    for (const m of disposals) m.delete();
  }
}

/**
 * Apply mesh imprints to a whole-bin `MeshData` (pipeline stage entry).
 * Returns the input unchanged when there's nothing to do or the subtraction
 * had to be skipped.
 */
export function applyMeshImprints(
  mesh: MeshData,
  params: BinParams,
  dims: ImprintDims,
  options?: ImprintOptions
): MeshData {
  if (!dims.solid || !hasMeshImprints(params)) return mesh;
  const frame = frameFromDimensions(params, dims);
  const result = imprintArrays(
    mesh.vertices,
    mesh.indices,
    mesh.faceGroups,
    params,
    frame,
    undefined,
    options
  );
  if (!result) return mesh;

  const { coarseLOD: _coarseLOD, ...rest } = mesh;
  return {
    ...rest,
    vertices: result.positions,
    normals: result.normals,
    indices: result.indices,
    triangleCount: result.indices.length / 3,
    faceGroups: result.faceGroups,
    // Regenerate feature edges from the imprinted mesh — the pocket rim gets
    // outlines and edges of removed faces disappear. Coarse LOD is dropped
    // (it has no pocket and only exists for distant preview).
    edgeVertices: creaseEdges({ vertices: result.positions, triangles: result.indices }),
  };
}

/**
 * Apply mesh imprints to one split piece's arrays (bin frame, before any
 * per-piece recentering). `pieceBounds` prefilters tools to those touching
 * the piece; a pocket straddling a seam subtracts from both pieces.
 */
export function imprintPieceArrays(
  positions: Float32Array,
  indices: Uint32Array,
  faceGroups: readonly FaceGroupData[] | undefined,
  params: BinParams,
  dims: ImprintDims,
  pieceBounds: Bounds2D,
  frameShift?: { readonly x: number; readonly y: number }
): TaggedArrays | null {
  if (!dims.solid || !hasMeshImprints(params)) return null;
  const base = frameFromDimensions(params, dims);
  // When the piece mesh was recentered (preview), tools move into the same
  // local frame: local = world − pieceCenter.
  const frame: ImprintFrame = frameShift
    ? { ...base, originX: base.originX - frameShift.x, originY: base.originY - frameShift.y }
    : base;
  return imprintArrays(positions, indices, faceGroups, params, frame, pieceBounds);
}
