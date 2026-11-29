/**
 * User-drawn split plans — pure conversions between the stored
 * chunk-size form ({@link SplitOverride}) and the seam offsets the mini-map
 * editor draws, plus the validity check that decides whether a stored plan
 * still describes the current plate.
 *
 * The editor and the planner speak different languages on purpose. The planner
 * has always consumed chunk SIZES (`colSizes`/`rowSizes`), so an override in
 * that form drops straight into `computeBaseplateTiling` with no downstream
 * change. A user, though, places CUTS — so the UI works in seam offsets from
 * the axis start and converts at the boundary.
 */

import { gridUnits } from '@gridfinity/branded-types';
import type { SplitOverride } from '@/core/types';
export {
  chunksToSeams,
  normalizeSplitOverride,
  seamPositions,
  toggleSeam,
} from '@/shared/utils/splitOverrideShape';

/** Seam offsets (any order) → the chunk sizes they cut `total` into. */
export function seamsToChunks(seams: readonly number[], total: number): number[] {
  const sorted = [...seams].sort((a, b) => a - b);
  const chunks: number[] = [];
  let previous = 0;
  for (const seam of sorted) {
    chunks.push(seam - previous);
    previous = seam;
  }
  chunks.push(total - previous);
  return chunks;
}

/** Build a stored plan from seam offsets on each axis. */
export function splitOverrideFromSeams(
  colSeams: readonly number[],
  rowSeams: readonly number[],
  width: number,
  depth: number
): SplitOverride {
  return {
    cols: seamsToChunks(colSeams, width).map(gridUnits),
    rows: seamsToChunks(rowSeams, depth).map(gridUnits),
  };
}
