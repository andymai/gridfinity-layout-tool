/** The walls that join a moved divider to the walls at its ends. */

import type { BinParams } from '@/shared/types/bin';
import { buildOverrideLookup, overrideKey } from '@/shared/types/bin';

/** A connecting wall, axis-aligned, between two ends of a moved divider run. Centre line in mm. */
export interface DividerJog {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

/** One grid line read from its two sides: the compartment before and after it at each cell along it. */
interface GridLineSides {
  readonly positions: number;
  readonly before: (pos: number) => number;
  readonly after: (pos: number) => number;
}

/**
 * Offsets, across the line, of the pieces of wall that must join at junction
 * `k` (between cells `k - 1` and `k` along the line); null when no piece of
 * this line needs one there.
 */
function jogIntervals(
  line: GridLineSides,
  k: number,
  lookup: ReadonlyMap<string, { offsetStart: number; offsetEnd: number; rakeDeg?: number }>,
  cellAcross: number
): Array<[number, number]> | null {
  const { before, after } = line;
  const pairOf = (pos: number) =>
    before(pos) !== after(pos) ? overrideKey(before(pos), after(pos)) : null;
  const leftKey = pairOf(k - 1);
  const rightKey = pairOf(k);
  // One run through the junction is one wall: nothing to join.
  if (leftKey !== null && leftKey === rightKey) return null;
  const left = leftKey === null ? undefined : lookup.get(leftKey);
  const right = rightKey === null ? undefined : lookup.get(rightKey);
  // A leaning piece is a plane the box could not follow down to the floor.
  if ((left?.rakeDeg ?? 0) !== 0 || (right?.rakeDeg ?? 0) !== 0) return null;
  const leftOffset = left?.offsetEnd ?? 0;
  const rightOffset = right?.offsetStart ?? 0;
  if (leftOffset === 0 && rightOffset === 0) return null;
  // A move past the next grid line crosses walls this cannot reason about.
  if (Math.max(Math.abs(leftOffset), Math.abs(rightOffset)) >= cellAcross) return null;

  // The cross walls end on the grid line, so the bands to close run from it
  // to each piece's end, split wherever the compartment on one side changes.
  const stops = [...new Set([0, leftOffset, rightOffset])].sort((p, q) => p - q);
  const bands = stops.slice(1).map((stop, i): [number, number] => [stops[i], stop]);
  const sideAt = (pos: number, key: string | null, offset: number, m: number) =>
    key === null || m < offset ? before(pos) : after(pos);

  const out: Array<[number, number]> = [];
  for (const [a, b] of bands) {
    const m = (a + b) / 2;
    const needed = sideAt(k - 1, leftKey, leftOffset, m) !== sideAt(k, rightKey, rightOffset, m);
    if (!needed) continue;
    // The cross wall on this side of the line, standing on its grid line,
    // already closes the band. One that moved too is a junction left alone.
    const band = m > 0 ? after : before;
    if (band(k - 1) === band(k)) {
      const last = out.at(-1);
      if (last?.[1] === a) last[1] = b;
      else out.push([a, b]);
      continue;
    }
    const cross = lookup.get(overrideKey(band(k - 1), band(k)));
    if (cross && (cross.offsetStart !== 0 || cross.offsetEnd !== 0 || (cross.rakeDeg ?? 0) !== 0)) {
      return null;
    }
  }
  return out;
}

/**
 * The walls that join a moved divider to the walls at its ends. Every wall
 * stands on its own grid line apart from its offset, so where two pieces of
 * one line sit at different offsets, the boundary between their compartments
 * jogs across the line, and without one of these the pockets on either side
 * meet through a gap. A jog goes in only where a compartment boundary needs
 * it and no upright cross wall already covers it. Pure — no WASM.
 */
export function dividerJogs(params: BinParams, innerW: number, innerD: number): DividerJog[] {
  const { cols, rows, cells, dividerOverrides } = params.compartments;
  if (!dividerOverrides || dividerOverrides.length === 0) return [];
  const lookup = buildOverrideLookup(dividerOverrides);
  const cellW = innerW / cols;
  const cellD = innerD / rows;
  const out: DividerJog[] = [];

  // Lines between rows run along X; their junctions sit on column lines.
  for (let b = 1; b < rows; b++) {
    const y = -innerD / 2 + b * cellD;
    const line: GridLineSides = {
      positions: cols,
      before: (col) => cells[(b - 1) * cols + col],
      after: (col) => cells[b * cols + col],
    };
    for (let k = 1; k < cols; k++) {
      const x = -innerW / 2 + k * cellW;
      for (const [a, c] of jogIntervals(line, k, lookup, cellD) ?? []) {
        out.push({ x0: x, y0: y + a, x1: x, y1: y + c });
      }
    }
  }

  // Lines between columns run along Y; their junctions sit on row lines.
  for (let b = 1; b < cols; b++) {
    const x = -innerW / 2 + b * cellW;
    const line: GridLineSides = {
      positions: rows,
      before: (row) => cells[row * cols + (b - 1)],
      after: (row) => cells[row * cols + b],
    };
    for (let k = 1; k < rows; k++) {
      const y = -innerD / 2 + k * cellD;
      for (const [a, c] of jogIntervals(line, k, lookup, cellW) ?? []) {
        out.push({ x0: x + a, y0: y, x1: x + c, y1: y });
      }
    }
  }
  return out;
}
