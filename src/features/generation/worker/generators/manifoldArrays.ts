/**
 * Indexed mesh arrays in and out of Manifold, with the feature tag of each face
 * kept through the booleans between the two.
 */

import type { Manifold, ManifoldToplevel } from 'manifold-3d';
import type { FaceGroupData, MeshData } from '../../bridge/types';
import { FeatureTag } from './featureTags';
import { extractPositions } from './meshImport';
import { computeCreaseNormals } from './meshImprintNormals';

interface RunEncoding {
  readonly runIndex: Uint32Array;
  readonly runOriginalID: Uint32Array;
  readonly idToTag: ReadonlyMap<number, number>;
}

export interface TaggedArrays {
  readonly positions: Float32Array;
  readonly normals: Float32Array;
  readonly indices: Uint32Array;
  readonly faceGroups: readonly FaceGroupData[] | undefined;
}

export const taggedArrays = (mesh: MeshData): TaggedArrays => ({
  positions: mesh.vertices,
  normals: mesh.normals,
  indices: mesh.indices,
  faceGroups: mesh.faceGroups,
});

export interface TaggedManifold {
  readonly manifold: Manifold;
  /** Tag of each provenance run, or null when the face groups could not become runs. */
  readonly idToTag: ReadonlyMap<number, number> | null;
}

/**
 * Encode `faceGroups` (index-unit ranges) as Manifold mesh runs so tags
 * survive the boolean. Gaps and untagged spans become UNKNOWN runs.
 */
function encodeRuns(
  module: ManifoldToplevel,
  indexCount: number,
  faceGroups: readonly FaceGroupData[] | undefined
): RunEncoding | null {
  const spans: { start: number; count: number; tag: number }[] = [];
  const sorted = [...(faceGroups ?? [])].sort((a, b) => a.start - b.start);
  let cursor = 0;
  for (const group of sorted) {
    if (group.start > cursor)
      spans.push({ start: cursor, count: group.start - cursor, tag: FeatureTag.UNKNOWN });
    if (group.start < cursor || group.count % 3 !== 0 || group.start % 3 !== 0) return null;
    spans.push({ start: group.start, count: group.count, tag: group.tag });
    cursor = group.start + group.count;
  }
  if (cursor > indexCount) return null;
  if (cursor < indexCount)
    spans.push({ start: cursor, count: indexCount - cursor, tag: FeatureTag.UNKNOWN });

  const firstId = module.Manifold.reserveIDs(spans.length);
  const runIndex = new Uint32Array(spans.length + 1);
  const runOriginalID = new Uint32Array(spans.length);
  const idToTag = new Map<number, number>();
  spans.forEach((span, i) => {
    runIndex[i] = span.start;
    runOriginalID[i] = firstId + i;
    idToTag.set(firstId + i, span.tag);
  });
  runIndex[spans.length] = indexCount;
  return { runIndex, runOriginalID, idToTag };
}

/** The mesh as a Manifold, or null when it is not watertight at Manifold's tolerance. */
export function manifoldFromArrays(
  module: ManifoldToplevel,
  positions: Float32Array,
  indices: Uint32Array,
  faceGroups: readonly FaceGroupData[] | undefined
): TaggedManifold | null {
  const runs = encodeRuns(module, indices.length, faceGroups);
  try {
    const mesh = new module.Mesh({
      numProp: 3,
      vertProperties: positions,
      triVerts: indices,
      ...(runs ? { runIndex: runs.runIndex, runOriginalID: runs.runOriginalID } : {}),
    });
    mesh.merge();
    return { manifold: new module.Manifold(mesh), idToTag: runs?.idToTag ?? null };
  } catch {
    return null;
  }
}

/** `tagOf` names the tag of a provenance run. Null drops the face groups. */
export function arraysFromManifold(
  solid: Manifold,
  tagOf: ((originalId: number) => number | undefined) | null
): TaggedArrays {
  const mesh = solid.getMesh();
  const positions =
    mesh.numProp === 3 ? mesh.vertProperties : extractPositions(mesh.vertProperties, mesh.numProp);

  let faceGroups: FaceGroupData[] | undefined;
  if (tagOf && mesh.runIndex.length > 1) {
    faceGroups = [];
    for (let r = 0; r < mesh.runOriginalID.length; r++) {
      const start = mesh.runIndex[r];
      const count = mesh.runIndex[r + 1] - start;
      if (count === 0) continue;
      const tag = tagOf(mesh.runOriginalID[r]) ?? FeatureTag.UNKNOWN;
      const previous = faceGroups.at(-1);
      if (previous && previous.tag === tag && previous.start + previous.count === start) {
        faceGroups[faceGroups.length - 1] = { ...previous, count: previous.count + count };
      } else {
        faceGroups.push({ start, count, tag });
      }
    }
  }
  return { ...computeCreaseNormals(positions, mesh.triVerts), faceGroups };
}
