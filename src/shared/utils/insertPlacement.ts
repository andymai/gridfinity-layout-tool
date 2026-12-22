import type { Insert } from '@/shared/types/bin';

export interface InsertFootprint {
  /** Left edge, in mm from the interior's center. */
  readonly x: number;
  /** Front edge, in mm from the interior's center. */
  readonly y: number;
  readonly width: number;
  readonly depth: number;
}

/**
 * The rectangle that an insert's pocket fills. A design gives `x` and `y` from
 * the interior's left and front edges to the pocket as it is cut, so a quarter
 * turn swaps its sides and keeps that corner where it is.
 */
export function insertFootprint(insert: Insert, innerW: number, innerD: number): InsertFootprint {
  const round = insert.shape === 'circle' || insert.shape === 'hexagon';
  const turned = insert.rotation === 90 || insert.rotation === 270;
  const [width, depth] = round
    ? [insert.width, insert.width]
    : turned
      ? [insert.depth, insert.width]
      : [insert.width, insert.depth];
  return { x: insert.x - innerW / 2, y: insert.y - innerD / 2, width, depth };
}
