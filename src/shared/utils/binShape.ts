import type { BinCellMask } from '@/core/types';
import { isPartialMask, MASK_CELL_SIZE, validateMask, type CellMask } from './cellMask';
import { isTurnedPlacement } from './placementTurn';

/** A footprint as placement reads it: a rectangle, and the shape inside it when the bin has one. */
export interface Footprint {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly depth: number;
  readonly cellMask?: BinCellMask;
  readonly halfTurned?: boolean;
}

export interface FootprintRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly depth: number;
}

/** Quarter turns counterclockwise, the way the layout's 3D preview turns a linked mesh. */
type Turn = 0 | 1 | 2 | 3;

const EPS = 1e-6;
const largestByMask = new WeakMap<CellMask, FootprintRect>();

function placedTurn(footprint: Footprint, mask: CellMask): Turn | undefined {
  const size = { width: mask.cols * MASK_CELL_SIZE, depth: mask.rows * MASK_CELL_SIZE };
  const half = footprint.halfTurned === true ? 2 : 0;
  if (
    Math.abs(footprint.width - size.width) < EPS &&
    Math.abs(footprint.depth - size.depth) < EPS
  ) {
    return half;
  }
  if (isTurnedPlacement(footprint, size)) return half === 2 ? 3 : 1;
  return undefined;
}

function turnCounterclockwise(mask: CellMask): CellMask {
  const { cols, rows, cells } = mask;
  const turned: (0 | 1)[] = new Array<0 | 1>(cols * rows);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      turned[c * rows + (rows - 1 - r)] = cells[r * cols + c];
    }
  }
  return { cols: rows, rows: cols, cells: turned };
}

const valid = new WeakMap<object, boolean>();
const turnedMasks = new WeakMap<BinCellMask, (CellMask | undefined)[]>();
const rectsByMask = new WeakMap<CellMask, readonly FootprintRect[]>();

// A layout from a file or another client can hold any value as a bin's mask,
// so the types are checked before anything reads the cells.
function usableMask(value: unknown): value is CellMask {
  if (typeof value !== 'object' || value === null) return false;
  let ok = valid.get(value);
  if (ok === undefined) {
    const mask = value as CellMask;
    ok =
      Number.isInteger(mask.cols) &&
      Number.isInteger(mask.rows) &&
      Array.isArray(mask.cells) &&
      validateMask(mask) === null &&
      isPartialMask(mask);
    valid.set(value, ok);
  }
  return ok;
}

function turnedMask(mask: CellMask, turn: Turn): CellMask {
  let byTurn = turnedMasks.get(mask);
  if (!byTurn) {
    byTurn = [mask];
    turnedMasks.set(mask, byTurn);
  }
  let out = byTurn[turn];
  if (!out) {
    out = turnCounterclockwise(turnedMask(mask, (turn - 1) as Turn));
    byTurn[turn] = out;
  }
  return out;
}

/**
 * The bin's shape as it stands in the drawer, or undefined for a plain
 * rectangle: no mask, a mask with every cell filled or one that fails
 * validation, or a footprint that is neither the mask's size nor its transpose.
 */
export function placedCellMask(footprint: Footprint): CellMask | undefined {
  const mask = footprint.cellMask;
  if (mask === undefined || !usableMask(mask)) return undefined;
  const turn = placedTurn(footprint, mask);
  return turn === undefined ? undefined : turnedMask(mask, turn);
}

export function sameCellMask(
  a: BinCellMask | null | undefined,
  b: BinCellMask | null | undefined
): boolean {
  if (!a || !b) return !a && !b;
  return a.cols === b.cols && a.rows === b.rows && a.cells.every((cell, i) => cell === b.cells[i]);
}

/**
 * A stored mask, copied, when it is a valid custom shape; undefined otherwise, so
 * a damaged mask leaves the bin a rectangle instead of costing the bin.
 */
export function wellFormedCellMask(value: unknown): BinCellMask | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const { cols, rows, cells } = value as Record<string, unknown>;
  if (!Number.isInteger(cols) || !Number.isInteger(rows) || !Array.isArray(cells)) {
    return undefined;
  }
  const mask = {
    cols: cols as number,
    rows: rows as number,
    cells: (cells as unknown[]).map((v) => v as 0 | 1),
  };
  return isPartialMask(mask) && validateMask(mask) === null ? mask : undefined;
}

export function isShapedFootprint(footprint: Footprint): boolean {
  return placedCellMask(footprint) !== undefined;
}

/** Filled cells merged into rectangles, in grid units from the mask's bottom-left corner. */
function maskRects(mask: CellMask): readonly FootprintRect[] {
  const cached = rectsByMask.get(mask);
  if (cached) return cached;
  const { cols, rows, cells } = mask;
  const rects: { c0: number; c1: number; r0: number; r1: number }[] = [];
  let open: typeof rects = [];
  for (let r = 0; r < rows; r++) {
    const runs: [number, number][] = [];
    for (let c = 0; c < cols; c++) {
      if (cells[r * cols + c] !== 1) continue;
      const start = c;
      while (c < cols && cells[r * cols + c] === 1) c++;
      runs.push([start, c]);
    }
    const next: typeof rects = [];
    for (const [c0, c1] of runs) {
      const below = open.find((rect) => rect.c0 === c0 && rect.c1 === c1);
      if (below) {
        below.r1 = r + 1;
        next.push(below);
      } else {
        const rect = { c0, c1, r0: r, r1: r + 1 };
        rects.push(rect);
        next.push(rect);
      }
    }
    open = next;
  }
  const out = rects.map(({ c0, c1, r0, r1 }) => ({
    x: c0 * MASK_CELL_SIZE,
    y: r0 * MASK_CELL_SIZE,
    width: (c1 - c0) * MASK_CELL_SIZE,
    depth: (r1 - r0) * MASK_CELL_SIZE,
  }));
  rectsByMask.set(mask, out);
  return out;
}

/** The rectangles a footprint covers in the drawer: one for a plain bin, several for a shape. */
export function footprintRects(footprint: Footprint): readonly FootprintRect[] {
  const mask = placedCellMask(footprint);
  if (!mask) {
    return [{ x: footprint.x, y: footprint.y, width: footprint.width, depth: footprint.depth }];
  }
  return maskRects(mask).map((r) => ({
    x: footprint.x + r.x,
    y: footprint.y + r.y,
    width: r.width,
    depth: r.depth,
  }));
}

/** The grid area that a footprint covers: its rectangle, or the cells of its shape. */
export function footprintArea(
  footprint: Pick<Footprint, 'width' | 'depth' | 'cellMask' | 'halfTurned'>
): number {
  const mask = placedCellMask({ x: 0, y: 0, ...footprint });
  if (!mask) return footprint.width * footprint.depth;
  const filled = mask.cells.reduce<number>((sum, cell) => sum + cell, 0);
  return filled * MASK_CELL_SIZE * MASK_CELL_SIZE;
}

/** Whether a point lies strictly inside one of the footprint's cells. */
export function footprintContains(footprint: Footprint, x: number, y: number): boolean {
  const { x: x0, y: y0, width, depth } = footprint;
  if (!(x > x0 && x < x0 + width && y > y0 && y < y0 + depth)) return false;
  const mask = placedCellMask(footprint);
  if (!mask) return true;
  const c = Math.min(mask.cols - 1, Math.floor((x - x0) / MASK_CELL_SIZE));
  const r = Math.min(mask.rows - 1, Math.floor((y - y0) / MASK_CELL_SIZE));
  return mask.cells[r * mask.cols + c] === 1;
}

/**
 * The largest rectangle of filled cells in the shape, in grid units from the
 * footprint's bottom-left corner. Unlike the pieces of {@link footprintRects},
 * it can span rows of different widths.
 */
export function largestShapeRect(footprint: Footprint): FootprintRect {
  const mask = placedCellMask(footprint);
  if (!mask) return { x: 0, y: 0, width: footprint.width, depth: footprint.depth };
  const cached = largestByMask.get(mask);
  if (cached) return cached;
  const { cols, rows, cells } = mask;
  const heights = new Array<number>(cols).fill(0);
  let best = { c0: 0, c1: 0, r0: 0, r1: 0, area: 0 };
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) heights[c] = cells[r * cols + c] === 1 ? heights[c] + 1 : 0;
    const stack: number[] = [];
    for (let c = 0; c <= cols; c++) {
      const h = c === cols ? 0 : heights[c];
      while (stack.length > 0 && heights[stack[stack.length - 1]] >= h) {
        const top = stack[stack.length - 1];
        stack.pop();
        const left = stack.length > 0 ? stack[stack.length - 1] + 1 : 0;
        const area = heights[top] * (c - left);
        if (area > best.area) best = { c0: left, c1: c, r0: r - heights[top] + 1, r1: r + 1, area };
      }
      stack.push(c);
    }
  }
  const rect = {
    x: best.c0 * MASK_CELL_SIZE,
    y: best.r0 * MASK_CELL_SIZE,
    width: (best.c1 - best.c0) * MASK_CELL_SIZE,
    depth: (best.r1 - best.r0) * MASK_CELL_SIZE,
  };
  largestByMask.set(mask, rect);
  return rect;
}
