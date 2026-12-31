/**
 * Bin export — converts the last generated solid to STL or STEP format.
 */

import { exportSTEP, getSolids, mesh } from 'brepjs';
import type { Shape3D } from 'brepjs';
import type { BinParams } from '@/shared/types/bin';
import type { ExportFormat, FaceGroupData } from '../../bridge/types';

import { generateBin } from './binOrchestrator';
import { FeatureTag } from './featureTags';
import { getLastSolid, isLastSolidReusableFor, setLastSolid } from './shapeCache';
import { paramsFingerprint } from '@/shared/generation/paramsFingerprint';
import { EXPORT_ANGULAR_TOLERANCE_RAD, EXPORT_TOLERANCE } from './utils/tolerances';
import { unwrapExportBlob } from './utils/exportUnwrap';
import { exportSolidMeshToStl, exportSolidToStl } from './utils/stlMeshFallback';
import { hasMeshImprints, prepareMeshImprints } from './meshImprint';
import {
  hasBinTexture,
  joinTextures,
  prepareBinTexture,
  texturedExportMesh,
  texturedStepSolid,
} from './binTexture';
import { deriveDimensions } from './pipeline/context';
import { resolveFloorTexture } from '@/shared/utils/textureShape';
import { toIndexedMeshData } from './utils/mesh';
import { taggedArrays, type TaggedArrays } from './manifoldArrays';
import { buildSTLBufferFromIndexed } from '../../export/stlExporter';
import { dropCollapsedTriangles } from '../../export/collapsedTriangles';
import { isWasmTrap } from '@/shared/generation/wasmTrap';
import { trapBehind } from '../kernelTrapLatch';

/** Export result with binary data and suggested file name. */
export interface ExportResult {
  readonly data: ArrayBuffer;
  readonly fileName: string;
  readonly faceGroups?: readonly FaceGroupData[];
}

function exportMesh(solid: Shape3D): TaggedArrays {
  return taggedArrays(
    toIndexedMeshData(
      mesh(solid, { tolerance: EXPORT_TOLERANCE, angularTolerance: EXPORT_ANGULAR_TOLERANCE_RAD })
    )
  );
}

/**
 * The exact solid that a STEP file gets. The cached solid never has the texture,
 * so `owned` says whether this one is a copy that the caller deletes.
 */
export function solidForStep(
  params: BinParams,
  solid: Shape3D
): { readonly solid: Shape3D; readonly owned: boolean } {
  if (!hasBinTexture(params)) return { solid, owned: false };
  const source = { params, dim: deriveDimensions(params, true) };
  const textured = texturedStepSolid(solid, source, exportMesh);
  return { solid: textured, owned: textured !== solid };
}

/** The writers keep collapsed triangles so the drop below can shift `faceGroups` with them. */
const KEEP_FOR_REMAP = { keepCollapsedTriangles: true } as const;

function stlFromMesh(
  { positions, normals, indices, faceGroups }: TaggedArrays,
  name: string
): ExportResult {
  const stl = buildSTLBufferFromIndexed(positions, normals, indices, name, KEEP_FOR_REMAP);
  const cleaned = dropCollapsedTriangles(stl, faceGroups);
  return { data: cleaned.data, fileName: `${name}.stl`, faceGroups: cleaned.faceGroups };
}

/**
 * Run a single export attempt against the current cached solid, regenerating
 * first unless the cache holds an export-quality solid built from these exact
 * params.
 *
 * `faceGroups` is captured so 3MF callers can map each STL triangle to a
 * feature tag. The match relies on brepjs's shape+tolerance mesh cache: the
 * regen path runs `mesh()` at `EXPORT_TOLERANCE`/`EXPORT_ANGULAR_TOLERANCE_RAD`
 * (the export branch of `computeTessellationTolerances`), and we re-mesh /
 * `exportSTL` with the same constants here so all three calls hit the same
 * cached tessellation.
 */
async function runExportAttempt(
  params: BinParams,
  format: ExportFormat,
  name: string,
  onProgress?: (progress: number) => void
): Promise<ExportResult> {
  onProgress?.(0.02);
  // Before the build: an await while the cached solid is in use lets another build delete it.
  await prepareBinTexture(params, true);

  // Mesh imprint designs export the imprinted MESH, never the BREP solid —
  // the pocket subtraction happens post-tessellation (meshImprintStage), so
  // `exportSolidToStl(solid, …)` would silently ship a bin without pockets.
  // A bin with a floor texture has an open floor, so it cannot have pockets.
  if (hasMeshImprints(params) && resolveFloorTexture(params) === null) {
    if (format === 'step') {
      throw new Error(
        'STEP export is not available for designs with mesh imprint cutouts — use STL or 3MF'
      );
    }
    await prepareMeshImprints(params);
    const meshData = generateBin(params, (_stage, p) => onProgress?.(0.02 + p * 0.9), true);
    onProgress?.(0.95);
    const smooth = taggedArrays(meshData);
    const source = { params, dim: deriveDimensions(params, true) };
    const result = stlFromMesh(joinTextures(smooth, source) ?? smooth, name);
    onProgress?.(1);
    return result;
  }

  let faceGroups: readonly FaceGroupData[] | undefined;
  if (!isLastSolidReusableFor(paramsFingerprint(params))) {
    // Generation is the bulk of export → map its stage progress to 2%–85%.
    const meshData = generateBin(params, (_stage, p) => onProgress?.(0.02 + p * 0.83), true);
    faceGroups = meshData.faceGroups;
  }
  onProgress?.(0.85);

  const solid = getLastSolid();
  if (!solid) {
    throw new Error('Failed to generate solid for export');
  }

  if (format === 'step') {
    // STEP carries exact BREP geometry; faceGroups don't ride along, so
    // skip the re-mesh that the STL/3MF path needs.
    const step = solidForStep(params, solid);
    try {
      const blob = unwrapExportBlob(exportSTEP(step.solid), 'STEP');
      const data = await blob.arrayBuffer();
      onProgress?.(1);
      return { data, fileName: `${name}.step` };
    } finally {
      if (step.owned) step.solid.delete();
    }
  }

  if (hasBinTexture(params)) {
    const source = { params, dim: deriveDimensions(params, true) };
    const result = stlFromMesh(texturedExportMesh(solid, source, exportMesh), name);
    onProgress?.(1);
    return result;
  }

  // Cached export-quality solid — re-derive faceGroups from the brepjs mesh
  // cache so STL→3MF gets per-triangle material indices.
  if (!faceGroups) {
    const m = mesh(solid, {
      tolerance: EXPORT_TOLERANCE,
      angularTolerance: EXPORT_ANGULAR_TOLERANCE_RAD,
    });
    faceGroups = m.faceGroups.map((g) => ({
      start: g.start,
      count: g.count,
      tag: g.origin !== 0 ? g.origin : FeatureTag.UNKNOWN,
    }));
  }

  onProgress?.(0.92);
  // `faceGroups` above indexes into the same mesh() tessellation the fallback
  // writes from, so 3MF material alignment survives an OCCT-writer failure.
  // brepkit's STL writer keeps only a compound's first solid and still reports
  // success, so a body exported beside an unfused socket goes straight to the
  // mesh writer.
  const data =
    getSolids(solid).length > 1
      ? exportSolidMeshToStl(
          solid,
          name,
          EXPORT_TOLERANCE,
          EXPORT_ANGULAR_TOLERANCE_RAD,
          KEEP_FOR_REMAP
        )
      : await exportSolidToStl(
          solid,
          name,
          EXPORT_TOLERANCE,
          EXPORT_ANGULAR_TOLERANCE_RAD,
          KEEP_FOR_REMAP
        );
  onProgress?.(1);
  const cleaned = dropCollapsedTriangles(data, faceGroups);
  return { data: cleaned.data, fileName: `${name}.stl`, faceGroups: cleaned.faceGroups };
}

/**
 * Export the last generated solid in the requested format. Tessellation is
 * fixed at `EXPORT_TOLERANCE` / `EXPORT_ANGULAR_TOLERANCE_RAD` so the faceGroups
 * captured at generation time line up with the triangles `exportSTL` emits
 * (brepjs caches `mesh()` by shape+tolerance — diverging here would silently
 * misalign per-triangle material indices in the 3MF).
 *
 * Strategy for robustness against intermittent kernel failures (GH):
 *
 * 1. **Regenerate when stale**: if the cached solid is missing, was produced
 *    by a preview pass, or belongs to a different design, rebuild with
 *    `forExport=true` first. Preview passes run `mesh()` at coarse tolerance,
 *    which attaches stale triangulation to the solid that `StlAPI.Write` may
 *    then reject; a different design's solid is simply the wrong shape, which
 * is what shipped mismatched bins in whole-layout ZIPs (GH).
 *
 * 2. **Retry once on failure**: if the first export attempt throws (e.g.
 *    `StlAPI.Write` returns false, WASM handle corruption, any other
 *    transient kernel state), discard the cached solid and regenerate
 *    from scratch, then retry. This handles failure modes beyond the
 * preview-quality case, which my root-cause analysis may
 *    not fully cover.
 *
 * STL: binary mesh at the fixed export tolerance.
 * STEP: exact BREP geometry (lossless, CAD-interoperable).
 */
export async function exportBin(
  params: BinParams,
  format: ExportFormat,
  onProgress?: (progress: number) => void
): Promise<ExportResult> {
  const name = `gridfinity-${params.width}x${params.depth}x${params.height}`;

  try {
    return await runExportAttempt(params, format, name, onProgress);
  } catch (firstError) {
    // A trap (see isWasmTrap) leaves nothing to retry on: the second attempt
    // would rerun the whole pipeline on the corrupted instance.
    if (isWasmTrap(trapBehind(firstError))) throw firstError;
    // Discard any cached state and try once more with a completely fresh
    // solid. If this second attempt also fails, rethrow the second error
    // — it's the one the user's export was actually blocked on, and the
    // fresh-solid path gives us the cleanest diagnostic stack.
    setLastSolid(null);
    try {
      return await runExportAttempt(params, format, name, onProgress);
    } catch (retryError) {
      // Attach context about the first failure so telemetry can see both.
      if (retryError instanceof Error && firstError instanceof Error) {
        retryError.cause = firstError;
      }
      throw retryError;
    }
  }
}
