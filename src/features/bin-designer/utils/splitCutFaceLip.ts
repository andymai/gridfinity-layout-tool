import { FeatureTag } from '@/shared/types/generation';
import type { FaceGroupData } from '@/shared/types/generation';
import {
  activeLipCells,
  getZoneColor,
  normalizeHex,
} from '@/features/bin-designer/types/featureColors';
import type { FeatureColorConfig } from '@/features/bin-designer/types/featureColors';
import type { LipGeom } from '@/features/bin-designer/utils/lipCornerClassifier';
import { faceNormals, splitByPlane } from '@/features/bin-designer/utils/lipSeamSplitter';

export interface CutFacePiece {
  readonly vertices: Float32Array;
  readonly normals: Float32Array;
  readonly faceGroups: readonly FaceGroupData[];
}

const PLANAR_TOLERANCE_MM = 1e-3;
const AXIS_NORMAL_MIN = 0.999;
const MAX_SEAM_GAP_MM = 0.5;

interface AxisFace {
  readonly axis: 0 | 1;
  readonly sign: 1 | -1;
  readonly coord: number;
}

function axisFaceOf(v: Float32Array, t: number): AxisFace | null {
  const b = t * 9;
  const ux = v[b + 3] - v[b];
  const uy = v[b + 4] - v[b + 1];
  const uz = v[b + 5] - v[b + 2];
  const wx = v[b + 6] - v[b];
  const wy = v[b + 7] - v[b + 1];
  const wz = v[b + 8] - v[b + 2];
  const n = [uy * wz - uz * wy, uz * wx - ux * wz, ux * wy - uy * wx];
  const len = Math.hypot(n[0], n[1], n[2]);
  if (len === 0) return null;
  for (const axis of [0, 1] as const) {
    if (Math.abs(n[axis]) / len < AXIS_NORMAL_MIN) continue;
    const c = v[b + axis];
    if (
      Math.abs(v[b + 3 + axis] - c) > PLANAR_TOLERANCE_MM ||
      Math.abs(v[b + 6 + axis] - c) > PLANAR_TOLERANCE_MM
    ) {
      return null;
    }
    return { axis, sign: n[axis] > 0 ? 1 : -1, coord: c };
  }
  return null;
}

const sideKey = (axis: number, sign: number): string => `${axis}:${sign}`;

function cutFaceMasks(pieces: readonly CutFacePiece[]): Uint8Array[] {
  const faces = pieces.map((p) =>
    Array.from({ length: p.vertices.length / 9 }, (_, t) => axisFaceOf(p.vertices, t))
  );
  const planes = faces.map((list) => {
    const bySide = new Map<string, Set<number>>();
    for (const f of list) {
      if (!f) continue;
      const key = sideKey(f.axis, f.sign);
      const set = bySide.get(key) ?? new Set<number>();
      set.add(f.coord);
      bySide.set(key, set);
    }
    return bySide;
  });

  const facesNeighbor = (i: number, f: AxisFace): boolean =>
    planes.some(
      (other, j) =>
        j !== i &&
        [...(other.get(sideKey(f.axis, -f.sign)) ?? [])].some((d) => {
          const gap = f.sign * (d - f.coord);
          return gap >= -PLANAR_TOLERANCE_MM && gap <= MAX_SEAM_GAP_MM;
        })
    );

  return faces.map((list, i) => {
    const memo = new Map<string, boolean>();
    return Uint8Array.from(list, (f) => {
      if (!f) return 0;
      const key = `${sideKey(f.axis, f.sign)}:${f.coord}`;
      let hit = memo.get(key);
      if (hit === undefined) {
        hit = facesNeighbor(i, f);
        memo.set(key, hit);
      }
      return hit ? 1 : 0;
    });
  });
}

function triangleTags(faceGroups: readonly FaceGroupData[], triangleCount: number): Int32Array {
  const tags = new Int32Array(triangleCount).fill(FeatureTag.UNKNOWN);
  for (const g of faceGroups) {
    const start = g.start / 3;
    const end = Math.min(start + g.count / 3, triangleCount);
    for (let i = start; i < end; i++) tags[i] = g.tag;
  }
  return tags;
}

function tagRuns(tags: readonly number[]): FaceGroupData[] {
  const groups: FaceGroupData[] = [];
  let start = 0;
  for (let i = 1; i <= tags.length; i++) {
    if (i < tags.length && tags[i] === tags[start]) continue;
    if (tags[start] !== FeatureTag.UNKNOWN) {
      groups.push({ start: start * 3, count: (i - start) * 3, tag: tags[start] });
    }
    start = i;
  }
  return groups;
}

function retagCutFaces(piece: CutFacePiece, mask: Uint8Array, floorZ: number): CutFacePiece {
  const tags = triangleTags(piece.faceGroups, mask.length);
  const positions: number[] = [];
  const outTags: number[] = [];
  for (let t = 0; t < mask.length; t++) {
    const parts = splitByPlane([Array.from(piece.vertices.subarray(t * 9, t * 9 + 9))], 2, floorZ);
    for (const part of parts) {
      positions.push(...part);
      const cz = (part[2] + part[5] + part[8]) / 3;
      outTags.push(mask[t] === 1 && cz > floorZ ? FeatureTag.LIP : tags[t]);
    }
  }
  const vertices = new Float32Array(positions);
  return { vertices, normals: faceNormals(vertices), faceGroups: tagRuns(outTags) };
}

export function lipColorDiffersFromBody(featureColors: FeatureColorConfig): boolean {
  const body = normalizeHex(featureColors.body);
  return activeLipCells(featureColors.lip).some(
    (cell) => normalizeHex(getZoneColor(featureColors, cell)) !== body
  );
}

export function extendLipAcrossCutFaces(
  pieces: readonly CutFacePiece[],
  geom: LipGeom
): CutFacePiece[] {
  const masks = cutFaceMasks(pieces);
  return pieces.map((piece, i) =>
    masks[i].includes(1) ? retagCutFaces(piece, masks[i], geom.floorZ) : piece
  );
}
