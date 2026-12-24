import type { Bound, SurfaceMesh } from '@/shared/components/preview/parts/clippedSurface';
import { clipInto, within } from '@/shared/components/preview/parts/clippedSurface';
import type { FaceGroupData } from '@/shared/types/generation';
import type { BinPart } from './partRegions';
import { placeFor } from './partRegions';

export interface TaggedMesh extends SurfaceMesh {
  readonly faceGroups?: readonly FaceGroupData[] | null;
}

export function tagOfTriangle({ faceGroups }: TaggedMesh, triangle: number): number | null {
  const at = triangle * 3;
  return faceGroups?.find(({ start, count }) => at >= start && at < start + count)?.tag ?? null;
}

/** Three corners a triangle, nine numbers each. `cut` keeps only what a cut view shows. */
export function partSurface(
  mesh: TaggedMesh,
  part: BinPart,
  parts: readonly BinPart[],
  cut: Bound | null = null
): Float32Array {
  const out: number[] = [];
  const groups = mesh.faceGroups ?? [{ start: 0, count: mesh.indices.length, tag: null }];
  for (const { start, count, tag } of groups) {
    clipInto(out, mesh, within(placeFor(part, tag, parts), cut), start, count);
  }
  return Float32Array.from(out);
}
