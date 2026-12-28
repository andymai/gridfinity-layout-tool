import { unwrap } from '@/core/result';
import { encodeMeshData, type MeshAsset } from '@/shared/generation/meshAsset';
import { buildSTLBufferFromIndexed } from '@/shared/generation/export';

/**
 * A closed block whose square bottom (`bottom` wide, at z 0) and square top
 * (`top` wide, at z `height`) share a centre: a box when the two match. It
 * starts at the origin, as the importer leaves every mesh.
 */
export function squareFrustum(
  bottom: number,
  top: number,
  height: number
): { positions: Float32Array; indices: Uint32Array } {
  const span = Math.max(bottom, top);
  const at = (w: number, z: number) => {
    const o = (span - w) / 2;
    return [o, o, z, o + w, o, z, o + w, o + w, z, o, o + w, z];
  };
  const positions = new Float32Array([...at(bottom, 0), ...at(top, height)]);
  // Outward-facing triangles: bottom 0-3, top 4-7, then the four sides.
  const indices = new Uint32Array([
    0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 1, 2, 6, 1, 6, 5, 2, 3, 7, 2, 7, 6, 3, 0,
    4, 3, 4, 7,
  ]);
  return { positions, indices };
}

/** The STL of a 10 mm box. An open box has one triangle too few. */
export function boxStl({ open = false } = {}): ArrayBuffer {
  const { positions, indices } = squareFrustum(10, 10, 10);
  const kept = open ? indices.subarray(3) : indices;
  return buildSTLBufferFromIndexed(positions, new Float32Array(0), kept, 'box');
}

/** {@link squareFrustum} as an inline asset, its silhouette the wider square. */
export async function squareFrustumAsset(
  bottom: number,
  top: number,
  height: number
): Promise<MeshAsset> {
  const { positions, indices } = squareFrustum(bottom, top, height);
  const span = Math.max(bottom, top);
  return {
    name: 'frustum',
    data: unwrap(await encodeMeshData(positions, indices)),
    triangleCount: indices.length / 3,
    sizeMm: { x: span, y: span, z: height },
    outlines: [
      [
        { x: 0, y: 0 },
        { x: span, y: 0 },
        { x: span, y: span },
        { x: 0, y: span },
      ],
    ],
  };
}
