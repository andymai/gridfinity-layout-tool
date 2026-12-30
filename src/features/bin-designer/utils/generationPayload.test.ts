import { describe, it, expect } from 'vitest';
import type { MeshData } from '@/shared/types/generation';
import { errorPayload, meshDataToPayload, toMeshPayload } from './generationPayload';

const mesh = {
  vertices: new Float32Array([0, 0, 0]),
  normals: new Float32Array([0, 0, 1]),
  indices: new Uint32Array([0]),
  edgeVertices: new Float32Array(0),
  triangleCount: 0,
  faceGroups: [{ feature: 'body', start: 0, count: 1 }],
} as unknown as MeshData;

describe('generation payload', () => {
  it('keeps the worker buffers and copies the face groups for the store', () => {
    const payload = meshDataToPayload(mesh);
    expect(payload.vertices).toBe(mesh.vertices);
    expect(payload.faceGroups).toEqual(mesh.faceGroups);
    expect(payload.faceGroups).not.toBe(mesh.faceGroups);
    expect(payload.error).toBeNull();
    expect(payload.timingMs).toBe(0);
  });

  it('keeps that the floor text found no room', () => {
    expect(meshDataToPayload({ ...mesh, floorTextOmitted: true }).floorTextOmitted).toBe(true);
    expect(meshDataToPayload(mesh).floorTextOmitted).toBeUndefined();
  });

  it('carries a build result timing', () => {
    expect(toMeshPayload({ mesh, timingMs: 42 }).timingMs).toBe(42);
  });

  it('keeps the pockets that a build left out for a missing file, and no empty list', () => {
    const pending = { mesh, timingMs: 1, meshesPending: true as const, pendingCutouts: ['c1'] };
    expect(toMeshPayload(pending).pendingCutouts).toEqual(['c1']);
    expect(toMeshPayload({ ...pending, pendingCutouts: [] })).not.toHaveProperty('pendingCutouts');
    expect(toMeshPayload({ mesh, timingMs: 1 })).not.toHaveProperty('pendingCutouts');
  });

  it('reports an error with no mesh', () => {
    expect(errorPayload('boom')).toEqual({
      vertices: null,
      normals: null,
      indices: null,
      edgeVertices: null,
      error: 'boom',
      timingMs: 0,
    });
  });
});
