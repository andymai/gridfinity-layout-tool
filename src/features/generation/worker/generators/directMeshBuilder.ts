/**
 * MeshBuilder for direct procedural mesh generation.
 *
 * Accumulates positions, normals, and triangle indices that the various add*
 * helpers append to. The final `build()` materializes typed arrays for
 * `MeshData`.
 */

import type { MeshData } from '../../bridge/types';

/** Line segments per rounded-corner quarter-arc. */
export const CORNER_SEGMENTS = 8;

/** Segments per magnet hole circle. */
export const CIRCLE_SEGMENTS = 16;

export class MeshBuilder {
  private readonly positions: number[] = [];
  private readonly norms: number[] = [];
  private readonly idx: number[] = [];

  /** Add a vertex with position and normal. Returns the vertex index. */
  pushVertex(x: number, y: number, z: number, nx: number, ny: number, nz: number): number {
    const index = this.positions.length / 3;
    this.positions.push(x, y, z);
    this.norms.push(nx, ny, nz);
    return index;
  }

  /** Add a triangle by 3 vertex indices (CCW winding from outside). */
  pushTriangle(a: number, b: number, c: number): void {
    this.idx.push(a, b, c);
  }

  /**
   * Add a quad by 4 vertex indices (CCW winding from outside).
   * Vertices must be in order: a-b-c-d forming a planar quad.
   * Splits into triangles (a,b,c) and (a,c,d).
   */
  pushQuad(a: number, b: number, c: number, d: number): void {
    this.idx.push(a, b, c, a, c, d);
  }

  /** Build the final MeshData. */
  build(): MeshData {
    return {
      vertices: new Float32Array(this.positions),
      normals: new Float32Array(this.norms),
      indices: new Uint32Array(this.idx),
      edgeVertices: new Float32Array(0),
      triangleCount: this.idx.length / 3,
    };
  }
}

/**
 * Compute two orthogonal tangent vectors for an axis-aligned normal.
 * Returns [ux,uy,uz, vx,vy,vz] such that u × v = (nx, ny, 0),
 * ensuring correct cylinder winding for both positive and negative normals.
 */
export function tangentVectors(
  nx: number,
  ny: number
): [number, number, number, number, number, number] {
  if (Math.abs(nx) > 0.9) {
    const s = Math.sign(nx);
    return [0, s, 0, 0, 0, 1]; // u=±Y, v=Z → u×v aligns with nx
  }
  if (Math.abs(ny) > 0.9) {
    const s = Math.sign(ny);
    return [-s, 0, 0, 0, 0, 1]; // u=∓X, v=Z → u×v = (0, s, 0) aligns with ny
  }
  return [1, 0, 0, 0, 1, 0]; // Normal along Z (fallback)
}
