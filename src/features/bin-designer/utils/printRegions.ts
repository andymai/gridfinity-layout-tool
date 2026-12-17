/** Rectangles and other convex outlines in plan, in mm, for the print estimate. */

import {
  boundsOf,
  subtractRegion,
  type ConvexRegion,
  type RegionBounds as Rect,
} from '@/shared/utils/convexRegion';

export type { RegionBounds as Rect } from '@/shared/utils/convexRegion';

export function centredRect(x: number, y: number, w: number, d: number): Rect {
  return { x0: x - w / 2, x1: x + w / 2, y0: y - d / 2, y1: y + d / 2 };
}

export function regionOf({ x0, x1, y0, y1 }: Rect): ConvexRegion {
  return [
    [x0, y0],
    [x1, y0],
    [x1, y1],
    [x0, y1],
  ];
}

const meet = (a: Rect, b: Rect): boolean =>
  a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;

/** Parts that cover what the regions cover together, each place once. */
export function withoutOverlap(regions: readonly ConvexRegion[]): readonly ConvexRegion[] {
  const bounds = regions.map(boundsOf);
  return regions.flatMap((region, i) =>
    regions
      .slice(0, i)
      .filter((_, j) => meet(bounds[i], bounds[j]))
      .reduce<readonly ConvexRegion[]>(
        (parts, earlier) => parts.flatMap((part) => subtractRegion(part, earlier)),
        [region]
      )
  );
}
