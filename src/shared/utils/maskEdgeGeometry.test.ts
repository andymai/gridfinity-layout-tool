import { describe, it, expect } from 'vitest';
import type { CellMask } from '@/shared/utils/cellMask';
import { MASK_CELL_SIZE } from '@/shared/utils/cellMask';
import type { MaskEdgeMm } from './maskEdgeGeometry';
import { maskEdgesMm } from './maskEdgeGeometry';

const PITCH = 42;

/** Build a mask from a picture: row 0 is the BOTTOM, matching grid convention. */
function maskFrom(rowsBottomFirst: readonly string[]): CellMask {
  const rows = rowsBottomFirst.length;
  const cols = rowsBottomFirst[0].length;
  const cells: (0 | 1)[] = [];
  for (const row of rowsBottomFirst) {
    for (const ch of row) cells.push(ch === '#' ? 1 : 0);
  }
  return { cols, rows, cells };
}

/** Is `(x, y)` inside the filled region? Cheap point-in-mask, for normal checks. */
function filledAt(mask: CellMask, x: number, y: number): boolean {
  const halfW = (mask.cols * MASK_CELL_SIZE * PITCH) / 2;
  const halfD = (mask.rows * MASK_CELL_SIZE * PITCH) / 2;
  const col = Math.floor((x + halfW) / (MASK_CELL_SIZE * PITCH));
  const row = Math.floor((y + halfD) / (MASK_CELL_SIZE * PITCH));
  if (col < 0 || col >= mask.cols || row < 0 || row >= mask.rows) return false;
  return mask.cells[row * mask.cols + col] === 1;
}

/** The point `mm` along the edge's inward normal from its middle. */
const step = (e: MaskEdgeMm, mm: number): [number, number] => [
  e.midX + e.inX * mm,
  e.midY + e.inY * mm,
];

describe('maskEdgesMm', () => {
  it('points every normal at material, on an L-shape', () => {
    // The reflex corner is the case a naive "interior is inward" rule gets wrong.
    const mask = maskFrom(['###', '###', '#..', '#..']);
    for (const e of maskEdgesMm(mask, PITCH, PITCH)) {
      expect(filledAt(mask, ...step(e, 1))).toBe(true);
      expect(filledAt(mask, ...step(e, -1))).toBe(false);
    }
  });

  it('points a hole’s normals OUTWARD from the hole, into the material', () => {
    // A hole winds CW, so a rule keyed on "CCW means inward is left" pushes its
    // band into the void.
    const mask = maskFrom(['####', '#..#', '#..#', '####']);
    const holeEdges = maskEdgesMm(mask, PITCH, PITCH).filter((e) => e.loop > 0);
    expect(holeEdges).toHaveLength(4);
    for (const e of holeEdges) {
      expect(filledAt(mask, ...step(e, 1))).toBe(true);
      expect(filledAt(mask, ...step(e, -1))).toBe(false);
    }
  });

  it('walks a plain square and centres it on the origin', () => {
    const edges = maskEdgesMm(maskFrom(['##', '##']), PITCH, PITCH);
    expect(edges).toHaveLength(4);
    const half = (2 * MASK_CELL_SIZE * PITCH) / 2;
    for (const e of edges) {
      expect(e.loop).toBe(0);
      expect(e.length).toBeCloseTo(2 * half, 6);
      expect(Math.abs(e.midX) === half || Math.abs(e.midY) === half).toBe(true);
    }
  });

  it('reports the outer loop first and every hole after it', () => {
    const edges = maskEdgesMm(maskFrom(['####', '#..#', '#..#', '####']), PITCH, PITCH);
    expect(edges.filter((e) => e.loop === 0)).toHaveLength(4);
    expect(new Set(edges.map((e) => e.loop))).toEqual(new Set([0, 1]));
  });

  it('scales each axis by its own pitch', () => {
    const edges = maskEdgesMm(maskFrom(['##', '##']), 42, 36);
    const alongX = edges.filter((e) => e.dirY === 0);
    const alongY = edges.filter((e) => e.dirX === 0);
    expect(alongX[0].length).toBeCloseTo(42, 6);
    expect(alongY[0].length).toBeCloseTo(36, 6);
  });
});
