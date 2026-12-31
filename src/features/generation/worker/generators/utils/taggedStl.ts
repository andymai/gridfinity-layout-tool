import type { FaceGroupData } from '@/features/generation/bridge/types';
import { dropCollapsedTriangles } from '@/features/generation/export/collapsedTriangles';
import { buildSTLBufferFromIndexed } from '@/features/generation/export/stlExporter';
import type { TaggedArrays } from '../manifoldArrays';

/** A binary STL, with face groups that index its triangles after the collapsed ones are dropped. */
export function stlFromMesh(
  { positions, normals, indices, faceGroups }: TaggedArrays,
  name: string
): { readonly data: ArrayBuffer; readonly faceGroups?: readonly FaceGroupData[] } {
  // The writer keeps collapsed triangles, so that the drop can shift the groups with them.
  const stl = buildSTLBufferFromIndexed(positions, normals, indices, name, {
    keepCollapsedTriangles: true,
  });
  return dropCollapsedTriangles(stl, faceGroups);
}
