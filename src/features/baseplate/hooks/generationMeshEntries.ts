/** Mesh-entry bookkeeping for baseplate generation results: per-piece entries, group fill-in, single-mesh views. */

import type { ResolvedBaseplateParams } from '@/shared/types/bin';
import type { MarginMeshEntry, PieceMeshEntry } from '../store/baseplatePageStore';
import type { GenerationResult } from '@/shared/generation/bridge';
import type { MarginPiece } from '@/shared/types/bin';
import type { BaseplateTiling } from '../types/tiling';

/** Build a PieceMeshEntry from a generation result and tiling piece metadata */
function buildPieceMeshEntry(
  result: GenerationResult,
  piece: {
    label: string;
    col: number;
    row: number;
    gridOffsetX: number;
    gridOffsetY: number;
    widthUnits: number;
    depthUnits: number;
    placementRotationDeg: 0 | 180;
  }
): PieceMeshEntry {
  return {
    label: piece.label,
    col: piece.col,
    row: piece.row,
    mesh: {
      vertices: result.mesh.vertices,
      normals: result.mesh.normals,
      indices: result.mesh.indices,
      edgeVertices: result.mesh.edgeVertices,
      error: null,
      timingMs: result.timingMs,
    },
    offsetX: piece.gridOffsetX,
    offsetY: piece.gridOffsetY,
    widthUnits: piece.widthUnits,
    depthUnits: piece.depthUnits,
    placementRotationDeg: piece.placementRotationDeg,
  };
}

export const EMPTY_MESH = {
  vertices: null,
  normals: null,
  indices: null,
  edgeVertices: null,
  error: null,
  timingMs: 0,
} as const;

/**
 * Fill one group's slots in the pre-sized piece-mesh array: the first piece
 * keeps the original result, duplicates get cloned typed arrays so Three.js
 * never shares buffers across pieces.
 */
export function fillGroupMeshEntries(
  meshEntries: PieceMeshEntry[],
  group: { indices: readonly number[] },
  pieces: BaseplateTiling['pieces'],
  result: GenerationResult
): void {
  group.indices.forEach((pieceIdx, j) => {
    const pieceResult = j === 0 ? result : cloneGenerationResult(result);
    meshEntries[pieceIdx] = buildPieceMeshEntry(pieceResult, pieces[pieceIdx]);
  });
}

/** Clone mesh buffers so each piece gets independent typed arrays for Three.js. */
function cloneGenerationResult(result: GenerationResult): GenerationResult {
  return {
    mesh: {
      ...result.mesh,
      vertices: result.mesh.vertices.slice(),
      normals: result.mesh.normals.slice(),
      indices: result.mesh.indices.slice(),
      edgeVertices: result.mesh.edgeVertices.slice(),
    },
    timingMs: 0,
  };
}

/** Single-mesh store payload for the unsplit baseplate (draft and BREP share this shape). */
export function toSingleMesh(result: GenerationResult) {
  return {
    vertices: result.mesh.vertices,
    normals: result.mesh.normals,
    indices: result.mesh.indices,
    edgeVertices: result.mesh.edgeVertices,
    error: null,
    timingMs: result.timingMs,
  };
}

export function toMarginMeshEntry(margin: MarginPiece, result: GenerationResult): MarginMeshEntry {
  return {
    id: margin.id,
    side: margin.side,
    mesh: toSingleMesh(result),
    worldOffsetMm: margin.worldOffsetMm,
    lengthMm: margin.lengthMm,
    bandThicknessMm: margin.bandThicknessMm,
    col: margin.col,
    row: margin.row,
  };
}

/**
 * True when there is a visible mesh on the canvas (single OR any split piece).
 *
 * Drives the "graceful BREP failure" branch: if a preview is on screen we keep
 * it visible and surface the BREP error as a toast instead of replacing the
 * canvas with a red error overlay.
 *
 * The null checks are spelled out on purpose: `mesh?.vertices !== null`
 * short-circuits to `undefined !== null` (true) when `mesh` itself is null and
 * would report a preview on a blank canvas.
 */
export function hasMeshOnScreen(state: {
  pieceMeshes: { length: number };
  generation: { mesh: { vertices: Float32Array | null } | null };
}): boolean {
  if (state.pieceMeshes.length > 0) return true;
  const mesh = state.generation.mesh;
  return mesh !== null && mesh.vertices !== null;
}

/**
 * True when the canvas has nothing to draw for this tiling. Narrower than
 * `hasMeshOnScreen`: split and unsplit plates render from different slots, so a
 * mesh in the other slot is not on screen.
 */
export function isBlankForTiling(
  state: Parameters<typeof hasMeshOnScreen>[0],
  tiling: Pick<BaseplateTiling, 'isSplit'>
): boolean {
  return !hasMeshOnScreen(
    tiling.isSplit
      ? { ...state, generation: { mesh: null } }
      : { ...state, pieceMeshes: { length: 0 } }
  );
}

type PopOutParams = Pick<ResolvedBaseplateParams, 'magnetHoles' | 'magnetPopOutHoles'>;

export function wantsPopOutHoles(params: PopOutParams): boolean {
  return params.magnetHoles && params.magnetPopOutHoles === true;
}

/** True when the plate on screen was drawn without the pop-out holes it should have. */
export function lacksPopOutHoles(
  state: { readonly showsPopOutHoles: boolean },
  params: PopOutParams
): boolean {
  return wantsPopOutHoles(params) && !state.showsPopOutHoles;
}

/** True for a placeholder an edit can replace at once, since it has no detail to lose. */
export function isReplaceableStandIn(
  state: { readonly showsStandIn: boolean; readonly showsPopOutHoles: boolean },
  params: PopOutParams
): boolean {
  return state.showsStandIn && lacksPopOutHoles(state, params);
}
