import type { Bound, Place, SurfaceMesh } from '@/shared/components/preview/parts/clippedSurface';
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

/** Of `own`, three corners a triangle, nine numbers each. `cut` keeps only what a cut view shows. */
export function partSurface(
  mesh: TaggedMesh,
  own: readonly BinPart[],
  parts: readonly BinPart[],
  cut: Bound | null = null
): Float32Array {
  const out: number[] = [];
  const groups = mesh.faceGroups ?? [{ start: 0, count: mesh.indices.length, tag: null }];
  // A mesh has thousands of groups and a handful of tags.
  const places = new Map<number | null, Place>();
  for (const { start, count, tag } of groups) {
    const place =
      places.get(tag) ??
      within(
        own.flatMap((part) => placeFor(part, tag, parts)),
        cut
      );
    places.set(tag, place);
    clipInto(out, mesh, place, start, count);
  }
  return Float32Array.from(out);
}
