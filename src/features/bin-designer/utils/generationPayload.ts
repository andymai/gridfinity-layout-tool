import type { GenerationBridge } from '@/shared/generation/bridge';
import type { generateBinDirect } from '@/shared/generation/directMesh';
import type { MeshData } from '@/shared/types/generation';
import type { GenerationResult } from '../types';

type BridgeResult = Awaited<ReturnType<GenerationBridge['generate']>>;

/**
 * Map a worker generation result to the store's mesh payload. The typed-array
 * buffers are referenced as-is — the worker cloned them before transfer, so
 * they're detached from worker memory — while the `readonly` faceGroups arrays
 * are spread into mutable copies the Immer store can ingest.
 */
export function toMeshPayload(result: BridgeResult): GenerationResult {
  const pending = result.pendingCutouts;
  return {
    ...meshDataToPayload(result.mesh),
    timingMs: result.timingMs,
    ...(pending !== undefined && pending.length > 0 ? { pendingCutouts: [...pending] } : {}),
  };
}

/** Map a bare `MeshData` (a persisted mesh, or a bridge result's mesh) to the store's payload. */
export function meshDataToPayload(mesh: MeshData): GenerationResult {
  return {
    vertices: mesh.vertices,
    normals: mesh.normals,
    indices: mesh.indices,
    edgeVertices: mesh.edgeVertices,
    faceGroups: mesh.faceGroups ? [...mesh.faceGroups] : undefined,
    coarseLOD: mesh.coarseLOD,
    lidMesh: mesh.lidMesh
      ? {
          ...mesh.lidMesh,
          faceGroups: mesh.lidMesh.faceGroups ? [...mesh.lidMesh.faceGroups] : undefined,
        }
      : undefined,
    // No face groups on these parts, so the readonly typed arrays are ingested
    // directly (Immer treats typed arrays as opaque leaves).
    stackPlateMesh: mesh.stackPlateMesh,
    slideTrayMesh: mesh.slideTrayMesh,
    detachableFeetMesh: mesh.detachableFeetMesh,
    knifeRestMesh: mesh.knifeRestMesh,
    slantSupportMesh: mesh.slantSupportMesh,
    labelPlates: mesh.labelPlates,
    labelTextOverflow: mesh.labelTextOverflow,
    typeStem: mesh.typeStem,
    floorTextOmitted: mesh.floorTextOmitted,
    error: null,
    timingMs: 0,
  };
}

/** A synchronous direct-mesh draft carries no face groups or LOD. */
export function directMeshToPayload(
  mesh: ReturnType<typeof generateBinDirect>,
  timingMs: number
): GenerationResult {
  return {
    vertices: mesh.vertices,
    normals: mesh.normals,
    indices: mesh.indices,
    edgeVertices: mesh.edgeVertices,
    error: null,
    timingMs,
  };
}

export function errorPayload(message: string, errorCode?: string): GenerationResult {
  return {
    vertices: null,
    normals: null,
    indices: null,
    edgeVertices: null,
    error: message,
    errorCode,
    timingMs: 0,
  };
}
