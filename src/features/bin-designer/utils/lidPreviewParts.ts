import { planFlatPartSeams } from '@/shared/utils/flatPartSeams';
import type { DividerBedFit } from '@/shared/utils/dividerJoint';
import { faceNormals, splitByPlane } from '@/features/bin-designer/utils/lipSeamSplitter';

export interface LidPreviewMesh {
  readonly vertices: Float32Array;
  readonly indices: Uint32Array;
}

export interface LidPreviewPart {
  readonly col: number;
  readonly row: number;
  readonly cols: number;
  readonly rows: number;
  readonly positions: Float32Array;
  readonly normals: Float32Array;
}

const EPS = 1e-7;

function cellOf(value: number, seams: readonly number[]): number {
  let i = 0;
  while (i < seams.length && value > seams[i] + EPS) i++;
  return i;
}

export function lidPreviewParts(
  mesh: LidPreviewMesh,
  fit: DividerBedFit | undefined
): LidPreviewPart[] {
  if (!fit || mesh.vertices.length === 0 || mesh.indices.length === 0) return [];

  const v = mesh.vertices;
  let xMin = Infinity;
  let xMax = -Infinity;
  let yMin = Infinity;
  let yMax = -Infinity;
  for (let i = 0; i < v.length; i += 3) {
    xMin = Math.min(xMin, v[i]);
    xMax = Math.max(xMax, v[i]);
    yMin = Math.min(yMin, v[i + 1]);
    yMax = Math.max(yMax, v[i + 1]);
  }

  const planned = planFlatPartSeams(xMax - xMin, yMax - yMin, fit);
  if (planned.x.length === 0 && planned.y.length === 0) return [];
  const centreX = (xMin + xMax) / 2;
  const centreY = (yMin + yMax) / 2;
  const seamsX = planned.x.map((x) => x + centreX);
  const seamsY = planned.y.map((y) => y + centreY);
  const cols = seamsX.length + 1;
  const rows = seamsY.length + 1;

  const buckets: number[][] = Array.from({ length: cols * rows }, () => []);
  const idx = mesh.indices;
  for (let t = 0; t < idx.length; t += 3) {
    const tri: number[] = [];
    for (let k = 0; k < 3; k++) {
      const o = idx[t + k] * 3;
      tri.push(v[o], v[o + 1], v[o + 2]);
    }
    let pieces: number[][] = [tri];
    for (const c of seamsX) pieces = splitByPlane(pieces, 0, c);
    for (const c of seamsY) pieces = splitByPlane(pieces, 1, c);
    for (const p of pieces) {
      const col = cellOf((p[0] + p[3] + p[6]) / 3, seamsX);
      const row = cellOf((p[1] + p[4] + p[7]) / 3, seamsY);
      buckets[row * cols + col].push(...p);
    }
  }

  const parts: LidPreviewPart[] = [];
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const flat = buckets[row * cols + col];
      if (flat.length === 0) continue;
      const positions = new Float32Array(flat);
      parts.push({ col, row, cols, rows, positions, normals: faceNormals(positions) });
    }
  }
  return parts;
}
