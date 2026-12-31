/**
 * Split bin operations — cutting, tessellating, and exporting bin pieces.
 *
 * Handles splitting a full bin solid into grid-aligned pieces via boolean
 * intersection, with split connectors.
 */

import { translate, mesh, meshEdges, exportSTEP, getKernelCapabilities } from 'brepjs';
import type { Bounds3D, Shape3D } from 'brepjs';
import type { BinParams } from '@/shared/types/bin';
import type { ExportFormat, FaceGroupData } from '../../bridge/types';

import { buildSTLBufferFromIndexed } from '@/features/generation/export/stlExporter';
import { dropCollapsedTriangles } from '@/features/generation/export/collapsedTriangles';
import { type GridPitch } from './gridPitch';
import { toIndexedMeshData } from './utils/mesh';
import { creaseEdges } from './utils';
import { PREVIEW_ANGULAR_TOLERANCE_RAD } from './utils/tolerances';
import { EDGE_ANGULAR_TOLERANCE_RAD } from '@/shared/constants/tessellation';
import { hasMeshImprints, imprintPieceArrays } from './meshImprint';
import {
  hasBinTexture,
  prepareBinTexture,
  textureBinPreview,
  texturedExportMesh,
  texturedStepSolid,
} from './binTexture';
import type { TextureSource } from './floorTexture';
import { unwrapExportBlob } from './utils/exportUnwrap';
import { dropPlugSeams } from './pipeline/floorPlugs';
import { deriveDimensions } from './pipeline/context';
import { taggedArrays, type TaggedArrays } from './manifoldArrays';

/** Result of a split export: array of piece buffers with grid labels */
export interface SplitExportResult {
  readonly pieces: Array<{
    readonly data: ArrayBuffer;
    readonly label: string;
    readonly col: number;
    readonly row: number;
    /** Per-triangle feature tags for the STL in `data`. Absent for STEP. */
    readonly faceGroups?: readonly FaceGroupData[];
  }>;
}

/** Result of split preview generation: mesh data per piece for Three.js */
export interface SplitPreviewResult {
  readonly pieces: Array<{
    readonly vertices: Float32Array;
    readonly normals: Float32Array;
    readonly indices: Uint32Array;
    readonly edgeVertices: Float32Array;
    readonly label: string;
    readonly col: number;
    readonly row: number;
    readonly widthUnits: number;
    readonly depthUnits: number;
    readonly offsetX: number;
    readonly offsetY: number;
    readonly faceGroups?: readonly FaceGroupData[];
  }>;
}

/** Preview tessellation tolerance: tightened for smooth normals on curved surfaces */
const PREVIEW_TOLERANCE = 0.1;

/** Metadata for a single split piece within the grid */
export interface SplitPieceInfo {
  readonly solid: Shape3D;
  readonly floorPlugs: readonly Bounds3D[];
  readonly label: string;
  readonly col: number;
  readonly row: number;
  /** Piece width in mm */
  readonly widthMm: number;
  /** Piece depth in mm */
  readonly depthMm: number;
  /** X offset of piece's left edge from bin origin, in mm */
  readonly xMinFromOrigin: number;
  /** Y offset of piece's bottom edge from bin origin, in mm */
  readonly yMinFromOrigin: number;
}

/**
 * Gap between the texture and the floor joint at a seam (mm), on top of the
 * joint itself, which moves the seam by the thickness of the floor.
 */
const SEAM_TEXTURE_GAP = 0.3;

function pieceTexture(
  piece: SplitPieceInfo,
  params: BinParams,
  outerW: number,
  outerD: number
): TextureSource {
  const dim = deriveDimensions(params, true);
  const inset = dim.floorThickness + SEAM_TEXTURE_GAP;
  const x0 = piece.xMinFromOrigin - outerW / 2;
  const y0 = piece.yMinFromOrigin - outerD / 2;
  return {
    params,
    dim,
    within: {
      x0: x0 + inset,
      x1: x0 + piece.widthMm - inset,
      y0: y0 + inset,
      y1: y0 + piece.depthMm - inset,
    },
  };
}

const pieceMesher =
  (tolerance: number, angularTolerance: number) =>
  (solid: Shape3D): TaggedArrays =>
    taggedArrays(toIndexedMeshData(mesh(solid, { tolerance, angularTolerance, cache: false })));

/**
 * Tessellate a split piece and serialize it to a binary STL ArrayBuffer.
 *
 * Path: `brepjs.mesh()` → `buildSTLBufferFromIndexed()`.
 *
 * We deliberately bypass brepjs's `exportSTL()` (which calls OCCT's
 * `StlAPI.Write`). For bins with a scoop ramp and walls tall enough that
 * the scoop radius is sizeable (e.g. height=9 → radius=29mm), the boolean
 * cut leaves a BREP topology that triangulates correctly via `mesh()` but
 * trips a silent failure in `StlAPI.Write` — exportSTL returns
 * `STL_EXPORT_FAILED` regardless of tolerance.
 *
 * Writing STL from the meshed triangle buffer ourselves removes the
 * dependency on OCCT's STL writer; `buildSTLBufferFromIndexed` runs on
 * the exact same triangles the preview path already renders cleanly.
 */
function tessellateAndExportPiece(
  piece: SplitPieceInfo,
  params: BinParams,
  outerW: number,
  outerD: number,
  tolerance: number,
  angularTolerance: number
): PieceExport {
  const { solid: pieceSolid } = piece;
  const meshOf = pieceMesher(tolerance, angularTolerance);
  try {
    let {
      positions: vertices,
      normals,
      indices,
      faceGroups,
    } = hasBinTexture(params)
      ? texturedExportMesh(pieceSolid, pieceTexture(piece, params, outerW, outerD), meshOf)
      : meshOf(pieceSolid);
    // Mesh imprint pockets subtract post-tessellation (they never exist on
    // the BREP solid). Export pieces stay in the bin frame, so tools place
    // directly; a pocket straddling a seam cuts every piece it touches.
    const imprinted = imprintPieceArrays(
      vertices,
      indices,
      faceGroups,
      params,
      deriveDimensions(params, true),
      {
        minX: piece.xMinFromOrigin - outerW / 2,
        minY: piece.yMinFromOrigin - outerD / 2,
        maxX: piece.xMinFromOrigin - outerW / 2 + piece.widthMm,
        maxY: piece.yMinFromOrigin - outerD / 2 + piece.depthMm,
      }
    );
    if (imprinted) {
      vertices = imprinted.positions;
      normals = imprinted.normals;
      indices = imprinted.indices;
      faceGroups = imprinted.faceGroups ? [...imprinted.faceGroups] : undefined;
    }
    const raw = buildSTLBufferFromIndexed(
      vertices,
      normals,
      indices,
      `gridfinity-piece-${piece.label}`,
      { keepCollapsedTriangles: true }
    );
    const cleaned = dropCollapsedTriangles(raw, faceGroups);
    return { data: cleaned.data, faceGroups: cleaned.faceGroups };
  } finally {
    pieceSolid.delete();
  }
}

/**
 * Write one split piece as STEP.
 *
 * STEP carries the exact BREP solid, so there is no tessellation and no mesh
 * imprint pass — the pocket subtraction only exists post-tessellation, which
 * is why {@link exportSplitBin} refuses STEP for an imprinted design instead
 * of silently shipping pieces without pockets.
 *
 * The piece keeps the bin's own coordinate frame, matching the STL path, so an
 * importer that opens every piece at once sees them already aligned.
 */
async function exportPieceAsStep(
  piece: SplitPieceInfo,
  params: BinParams,
  outerW: number,
  outerD: number,
  meshOf: (solid: Shape3D) => TaggedArrays
): Promise<PieceExport> {
  const { solid: pieceSolid } = piece;
  let exported = pieceSolid;
  try {
    if (hasBinTexture(params)) {
      exported = texturedStepSolid(pieceSolid, pieceTexture(piece, params, outerW, outerD), meshOf);
    }
    const blob = unwrapExportBlob(exportSTEP(exported), 'STEP');
    return { data: await blob.arrayBuffer() };
  } finally {
    if (exported !== pieceSolid) exported.delete();
    pieceSolid.delete();
  }
}

/** One written split piece. `faceGroups` index the STL's triangles; STEP has none. */
export interface PieceExport {
  readonly data: ArrayBuffer;
  readonly faceGroups?: readonly FaceGroupData[];
}

/**
 * Write one split piece in the requested format. Both branches dispose the
 * piece solid — callers only clean up pieces they never handed over.
 */
export async function exportPiece(
  piece: SplitPieceInfo,
  params: BinParams,
  outerW: number,
  outerD: number,
  tolerance: number,
  angularTolerance: number,
  format: ExportFormat
): Promise<PieceExport> {
  if (format === 'step') {
    const meshOf = pieceMesher(tolerance, angularTolerance);
    return exportPieceAsStep(piece, params, outerW, outerD, meshOf);
  }
  await prepareBinTexture(params, true);
  return tessellateAndExportPiece(piece, params, outerW, outerD, tolerance, angularTolerance);
}

/**
 * STEP describes a solid, and a mesh imprint is carved out of the tessellated
 * mesh after the solid exists — so an imprinted design has no solid that
 * describes it. Mirrors `exportBin`'s guard: refuse rather than ship pieces
 * missing their pockets.
 */
export function assertStepExportable(params: BinParams, format: ExportFormat): void {
  if (format === 'step' && hasMeshImprints(params)) {
    throw new Error(
      'STEP export is not available for designs with mesh imprint cutouts — use STL or 3MF'
    );
  }
}

/** Tessellate a split piece into preview mesh data */
export function tessellatePiece(
  piece: SplitPieceInfo,
  params: BinParams,
  outerW: number,
  outerD: number,
  pitch: GridPitch
): SplitPreviewResult['pieces'][number] {
  const {
    solid: pieceSolid,
    label,
    col,
    row,
    widthMm,
    depthMm,
    xMinFromOrigin,
    yMinFromOrigin,
  } = piece;

  const { baseOffsetZ } = deriveDimensions(params, true);
  const pieceCenterX = xMinFromOrigin - outerW / 2 + widthMm / 2;
  const pieceCenterY = yMinFromOrigin - outerD / 2 + depthMm / 2;

  // translate() returns a fresh shape; the original pieceSolid is never used
  // again after tessellation, so dispose it here. Without this the per-piece
  // boolean solids leak WASM memory across repeated preview generations.
  let meshData;
  try {
    const centeredPiece = translate(pieceSolid, [-pieceCenterX, -pieceCenterY, 0]);
    // Dispose centeredPiece in a finally so a throw in mesh()/meshEdges()/
    // creaseEdges() doesn't leak the translated WASM handle.
    try {
      const shapeMesh = mesh(centeredPiece, {
        tolerance: PREVIEW_TOLERANCE,
        angularTolerance: PREVIEW_ANGULAR_TOLERANCE_RAD,
      });
      // Build-time kernels (manifold draft) have no B-rep topology, so
      // `meshEdges()` returns the full triangle wireframe — every facet line,
      // not feature edges. That paints the freshly-cut faces and curved socket
      // walls as wireframe noise. Recover clean feature edges from the mesh via
      // dihedral crease detection, mirroring `tessellateStage` for whole bins.
      const buildTime = getKernelCapabilities().tessellationModel === 'build-time';
      const edgeLines = buildTime
        ? creaseEdges(shapeMesh)
        : meshEdges(centeredPiece, {
            tolerance: PREVIEW_TOLERANCE,
            angularTolerance: EDGE_ANGULAR_TOLERANCE_RAD,
          }).lines;
      const at = [-pieceCenterX, -pieceCenterY, baseOffsetZ] as const;
      meshData = toIndexedMeshData(shapeMesh, dropPlugSeams(edgeLines, piece.floorPlugs, at));
    } finally {
      centeredPiece.delete();
    }
  } finally {
    pieceSolid.delete();
  }

  // Mesh imprint pockets subtract post-tessellation. The preview mesh was
  // recentered on the piece, so tools shift into the same local frame and the
  // clip bounds are the piece's local bbox.
  const imprinted = imprintPieceArrays(
    meshData.vertices,
    meshData.indices,
    meshData.faceGroups,
    params,
    deriveDimensions(params, false),
    { minX: -widthMm / 2, minY: -depthMm / 2, maxX: widthMm / 2, maxY: depthMm / 2 },
    { x: pieceCenterX, y: pieceCenterY }
  );
  if (imprinted) {
    meshData = {
      ...meshData,
      vertices: imprinted.positions,
      normals: imprinted.normals,
      indices: imprinted.indices,
      edgeVertices: creaseEdges({ vertices: imprinted.positions, triangles: imprinted.indices }),
      faceGroups: imprinted.faceGroups ? [...imprinted.faceGroups] : undefined,
    };
  }
  if (hasBinTexture(params)) {
    meshData = textureBinPreview(meshData, {
      ...pieceTexture(piece, params, outerW, outerD),
      origin: { x: pieceCenterX, y: pieceCenterY },
    });
  }

  return {
    vertices: meshData.vertices,
    normals: meshData.normals,
    indices: meshData.indices,
    edgeVertices: meshData.edgeVertices,
    ...(meshData.faceGroups ? { faceGroups: meshData.faceGroups } : {}),
    label,
    col,
    row,
    widthUnits: widthMm / pitch.x,
    depthUnits: depthMm / pitch.y,
    offsetX: xMinFromOrigin / pitch.x,
    offsetY: yMinFromOrigin / pitch.y,
  };
}
