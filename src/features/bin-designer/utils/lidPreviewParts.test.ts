import { describe, it, expect } from 'vitest';
import { planFlatPartSeams } from '@/shared/utils/flatPartSeams';
import type { DividerBedFit } from '@/shared/utils/dividerJoint';
import { LID_FIT_CLEARANCE } from '@/features/bin-designer/types';
import { lidPreviewParts } from '@/features/bin-designer/utils/lidPreviewParts';

const GRID_MM = 42;
const BED: DividerBedFit = { printBed: { widthMm: 256, depthMm: 256 }, nozzleSizeMm: 0.4 };

function boxMesh(
  w: number,
  d: number,
  h: number,
  cx = 0,
  cy = 0
): { vertices: Float32Array; indices: Uint32Array } {
  const x0 = cx - w / 2;
  const x1 = cx + w / 2;
  const y0 = cy - d / 2;
  const y1 = cy + d / 2;
  const vertices = new Float32Array([
    x0,
    y0,
    0,
    x1,
    y0,
    0,
    x1,
    y1,
    0,
    x0,
    y1,
    0,
    x0,
    y0,
    h,
    x1,
    y0,
    h,
    x1,
    y1,
    h,
    x0,
    y1,
    h,
  ]);
  const indices = new Uint32Array([
    0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 1, 2, 6, 1, 6, 5, 2, 3, 7, 2, 7, 6, 3, 0,
    4, 3, 4, 7,
  ]);
  return { vertices, indices };
}

function triArea(p: ArrayLike<number>, i: number): number {
  const ux = p[i + 3] - p[i];
  const uy = p[i + 4] - p[i + 1];
  const uz = p[i + 5] - p[i + 2];
  const vx = p[i + 6] - p[i];
  const vy = p[i + 7] - p[i + 1];
  const vz = p[i + 8] - p[i + 2];
  return Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) / 2;
}

function totalArea(positions: ArrayLike<number>): number {
  let a = 0;
  for (let i = 0; i < positions.length; i += 9) a += triArea(positions, i);
  return a;
}

function indexedPositions(mesh: { vertices: Float32Array; indices: Uint32Array }): number[] {
  return Array.from(mesh.indices).flatMap((v) => [
    mesh.vertices[v * 3],
    mesh.vertices[v * 3 + 1],
    mesh.vertices[v * 3 + 2],
  ]);
}

function bounds(positions: ArrayLike<number>): {
  xMin: number;
  xMax: number;
  yMin: number;
  yMax: number;
} {
  let xMin = Infinity;
  let xMax = -Infinity;
  let yMin = Infinity;
  let yMax = -Infinity;
  for (let i = 0; i < positions.length; i += 3) {
    xMin = Math.min(xMin, positions[i]);
    xMax = Math.max(xMax, positions[i]);
    yMin = Math.min(yMin, positions[i + 1]);
    yMax = Math.max(yMax, positions[i + 1]);
  }
  return { xMin, xMax, yMin, yMax };
}

describe('lidPreviewParts', () => {
  it("cuts a 7 x 7 bin's lid into 4 parts on a 256 mm bed", () => {
    const size = 7 * GRID_MM - 2 * LID_FIT_CLEARANCE;
    const cx = 3;
    const cy = -2;
    const mesh = boxMesh(size, size, 6, cx, cy);
    const parts = lidPreviewParts(mesh, BED);

    expect(parts).toHaveLength(4);

    const seams = planFlatPartSeams(size, size, BED);
    const xs = [cx - size / 2, ...seams.x.map((s) => s + cx), cx + size / 2];
    const ys = [cy - size / 2, ...seams.y.map((s) => s + cy), cy + size / 2];
    const cells = new Set<string>();
    for (const part of parts) {
      const b = bounds(part.positions);
      const col = xs.findIndex(
        (x, i) => i + 1 < xs.length && b.xMin >= x - 1e-6 && b.xMax <= xs[i + 1] + 1e-6
      );
      const row = ys.findIndex(
        (y, i) => i + 1 < ys.length && b.yMin >= y - 1e-6 && b.yMax <= ys[i + 1] + 1e-6
      );
      expect(col).toBeGreaterThanOrEqual(0);
      expect(row).toBeGreaterThanOrEqual(0);
      expect(part.col).toBe(col);
      expect(part.row).toBe(row);
      cells.add(`${col},${row}`);
    }
    expect(cells.size).toBe(4);

    const seamPlanes = seams.x.length + seams.y.length;
    const capArea = seamPlanes * 2 * size * 6;
    const inputArea = totalArea(indexedPositions(mesh));
    const partsArea = parts.reduce((a, p) => a + totalArea(p.positions), 0);
    expect(Math.abs(partsArea - (inputArea + capArea)) / inputArea).toBeLessThan(1e-6);
  });

  it('closes each cut with a flat face that points out of its part', () => {
    const size = 7 * GRID_MM - 2 * LID_FIT_CLEARANCE;
    const h = 6;
    const parts = lidPreviewParts(boxMesh(size, size, h, 3, -2), BED);
    expect(parts).toHaveLength(4);

    for (const part of parts) {
      const b = bounds(part.positions);
      const partW = b.xMax - b.xMin;
      const partD = b.yMax - b.yMin;
      const facing = { px: 0, nx: 0, py: 0, ny: 0 };
      for (let i = 0; i < part.positions.length; i += 9) {
        const nx = part.normals[i];
        const ny = part.normals[i + 1];
        const area = triArea(part.positions, i);
        if (nx > 0.99) facing.px += area;
        if (nx < -0.99) facing.nx += area;
        if (ny > 0.99) facing.py += area;
        if (ny < -0.99) facing.ny += area;
      }
      expect(facing.px).toBeCloseTo(partD * h, 4);
      expect(facing.nx).toBeCloseTo(partD * h, 4);
      expect(facing.py).toBeCloseTo(partW * h, 4);
      expect(facing.ny).toBeCloseTo(partW * h, 4);
    }
  });

  it('caps a lid with a hole as a ring, leaving the hole open', () => {
    const size = 7 * GRID_MM - 2 * LID_FIT_CLEARANCE;
    const h = 6;
    const hole = 20;
    const outer = boxMesh(size, size, h);
    const inner = boxMesh(hole, hole, h);
    const innerIdx = Array.from(inner.indices);
    const flipped: number[] = [];
    for (let i = 0; i < innerIdx.length; i += 3) {
      flipped.push(innerIdx[i] + 8, innerIdx[i + 2] + 8, innerIdx[i + 1] + 8);
    }
    const mesh = {
      vertices: new Float32Array([...outer.vertices, ...inner.vertices]),
      indices: new Uint32Array([...outer.indices, ...flipped]),
    };
    const parts = lidPreviewParts(mesh, BED);
    expect(parts).toHaveLength(4);

    let capArea = 0;
    for (const part of parts) {
      for (let i = 0; i < part.positions.length; i += 9) {
        const n = Math.abs(part.normals[i]) + Math.abs(part.normals[i + 1]);
        const cx = (part.positions[i] + part.positions[i + 3] + part.positions[i + 6]) / 3;
        const cy = (part.positions[i + 1] + part.positions[i + 4] + part.positions[i + 7]) / 3;
        const onSeam = Math.abs(cx) < 1e-4 || Math.abs(cy) < 1e-4;
        if (n > 0.99 && onSeam) capArea += triArea(part.positions, i);
      }
    }
    expect(capArea).toBeCloseTo(2 * 2 * (size - hole) * h, 3);
  });

  it('keeps a lid that fits the bed whole', () => {
    const size = 2 * GRID_MM - 2 * LID_FIT_CLEARANCE;
    expect(lidPreviewParts(boxMesh(size, size, 6), BED)).toEqual([]);
  });

  it('keeps the lid whole without a bed fit', () => {
    const size = 7 * GRID_MM - 2 * LID_FIT_CLEARANCE;
    expect(lidPreviewParts(boxMesh(size, size, 6), undefined)).toEqual([]);
  });
});
