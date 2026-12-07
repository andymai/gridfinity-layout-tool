/**
 * Split position calculator for oversized bin splitting.
 *
 * Shared by bin-designer (split export/preview), grid-editor (split line
 * overlay) and the layout ZIP, so every surface cuts the same pieces.
 *
 * Two modes, picked by whether the caller passes the axis's foot cells:
 *
 *  - Equal: the minimum number of equal pieces, `ceil(S / M)` of `S / ceil(S / M)`
 *    each. A 5-unit bin becomes 2.5 + 2.5, cutting through a foot.
 *  - Grid lines: cuts land only on the boundaries between `footCells`, so every
 *    piece keeps whole feet and seats in a baseplate on its own. It can take one
 *    more piece than equal (9 units on a 4.5-unit bed is 3 + 3 + 3, not 4.5 + 4.5).
 */

/** How an oversized bin is cut. Absent on a design = `'equal'`. */
export type SplitMode = 'equal' | 'gridLines';

export const SPLIT_MODES: readonly SplitMode[] = ['equal', 'gridLines'];

export function isSplitMode(value: unknown): value is SplitMode {
  return value === 'equal' || value === 'gridLines';
}

const EPS = 1e-9;

function equalPieceSizes(size: number, maxSize: number): number[] {
  const pieceCount = Math.ceil(size / maxSize);
  return Array.from({ length: pieceCount }, () => size / pieceCount);
}

/**
 * Contiguous groups of `cells`, each summing to at most `maxSize`, in the fewest
 * groups, and among those the most even (least sum of squares). Ties go to the
 * larger piece first. Null when a single cell already overruns `maxSize`.
 */
function gridPieceSizes(cells: readonly number[], maxSize: number): number[] | null {
  if (cells.some((c) => c > maxSize + EPS)) return null;
  const n = cells.length;
  const prefix = [0];
  for (const c of cells) prefix.push(prefix[prefix.length - 1] + c);
  const span = (from: number, to: number): number => prefix[to] - prefix[from];

  let minPieces = 0;
  let acc = 0;
  for (const c of cells) {
    if (minPieces === 0 || acc + c > maxSize + EPS) {
      minPieces += 1;
      acc = 0;
    }
    acc += c;
  }

  // cost[k][i]: least sum of squares cutting cells[i..] into k pieces; next[k][i]
  // is where the first of those pieces ends.
  const cost: number[][] = [];
  const next: number[][] = [];
  for (let k = 0; k <= minPieces; k++) {
    cost.push(new Array<number>(n + 1).fill(Infinity));
    next.push(new Array<number>(n + 1).fill(-1));
  }
  cost[0][n] = 0;
  for (let k = 1; k <= minPieces; k++) {
    for (let i = 0; i < n; i++) {
      for (let j = n; j > i; j--) {
        const piece = span(i, j);
        if (piece > maxSize + EPS) continue;
        const total = piece * piece + cost[k - 1][j];
        if (total < cost[k][i] - EPS) {
          cost[k][i] = total;
          next[k][i] = j;
        }
      }
    }
  }

  const sizes: number[] = [];
  let i = 0;
  for (let k = minPieces; k > 0; k--) {
    const j = next[k][i];
    if (j < 0) return null;
    sizes.push(span(i, j));
    i = j;
  }
  return sizes;
}

/**
 * Piece sizes along one axis, in grid units, from the negative edge.
 *
 * Pass `footCells` (the axis's foot widths in order, summing to `size`) to cut
 * on grid lines. Falls back to equal pieces when the cells don't describe the
 * axis or a single foot is wider than `maxSize`.
 */
export function getSplitPieceSizes(
  size: number,
  maxSize: number,
  footCells?: readonly number[]
): number[] {
  if (size <= maxSize) return [size];
  if (footCells && footCells.length > 0) {
    const total = footCells.reduce((sum, c) => sum + c, 0);
    if (Math.abs(total - size) < 1e-6) {
      const sizes = gridPieceSizes(footCells, maxSize);
      if (sizes) return sizes;
    }
  }
  return equalPieceSizes(size, maxSize);
}

/** Split line positions along an axis (grid units, relative to 0). */
export function getSplitPositions(
  size: number,
  maxSize: number,
  offset = 0,
  footCells?: readonly number[]
): number[] {
  const sizes = getSplitPieceSizes(size, maxSize, footCells);
  const positions: number[] = [];
  let at = offset;
  for (let i = 0; i < sizes.length - 1; i++) {
    at += sizes[i] ?? 0;
    positions.push(at);
  }
  return positions;
}

export function getSplitPieceCount(
  width: number,
  depth: number,
  maxWidth: number,
  maxDepth: number = maxWidth,
  footCellsX?: readonly number[],
  footCellsY?: readonly number[]
): number {
  return (
    getSplitPieceSizes(width, maxWidth, footCellsX).length *
    getSplitPieceSizes(depth, maxDepth, footCellsY).length
  );
}

/** Convert split positions from grid units to mm, relative to bin center. */
export function getSplitPlanePositionsMm(
  sizeGridUnits: number,
  maxGridUnits: number,
  gridSizeMm: number,
  footCells?: readonly number[]
): number[] {
  const positions = getSplitPositions(sizeGridUnits, maxGridUnits, 0, footCells);
  const halfSize = (sizeGridUnits * gridSizeMm) / 2;

  return positions.map((pos) => pos * gridSizeMm - halfSize).sort((a, b) => a - b);
}
