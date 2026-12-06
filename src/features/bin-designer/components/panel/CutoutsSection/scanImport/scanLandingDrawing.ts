import type { Cutout } from '@/features/bin-designer/types';
import type { MeshAssetEntry } from '@/shared/generation/meshAsset';
import type { CellMask } from '@/shared/utils/cellMask';
import { expandCutoutArray } from '@/shared/utils/cutoutArray';
import {
  cutoutHoleRings,
  cutoutOutlineRing,
  meshOutlineRings,
  type OutlineRing,
} from '@/shared/utils/cutoutOutline';
import { getRotatedBounds } from '../geometryCore';

export interface DrawnPocket {
  readonly key: string;
  readonly rings: readonly OutlineRing[];
  readonly holes: readonly OutlineRing[];
}

/**
 * Every pocket a cutout cuts, as rings in the floor's frame: one for each copy
 * of a repeated cutout, and a mesh cutout by the outlines of its mesh. A pocket
 * with no outline to draw shows as its box, because the landing still keeps
 * clear of it.
 */
export function drawnPockets(
  cutout: Cutout,
  meshAssets: Readonly<Record<string, MeshAssetEntry>> | undefined
): DrawnPocket[] {
  return expandCutoutArray(cutout).map((one, index) => {
    const ring = one.shape === 'mesh' ? null : cutoutOutlineRing(one);
    const rings = one.shape === 'mesh' ? meshOutlineRings(one, meshAssets?.[one.meshId ?? '']) : [];
    if (ring) rings.push(ring);
    if (rings.length === 0) {
      const b = getRotatedBounds(one);
      rings.push([
        [b.minX, b.minY],
        [b.maxX, b.minY],
        [b.maxX, b.maxY],
        [b.minX, b.maxY],
      ]);
    }
    return {
      key: `${cutout.id}:${index}`,
      rings,
      holes: one.shape === 'mesh' ? [] : cutoutHoleRings(one),
    };
  });
}

/**
 * A custom footprint as two SVG paths: `fill` covers the cells the floor has,
 * and `edge` runs only where a cell meets a missing one or the outside, so no
 * line shows between two cells of one floor.
 */
export function maskFloorPaths(
  mask: CellMask,
  width: number,
  depth: number
): { readonly fill: string; readonly edge: string } {
  const w = width / mask.cols;
  const d = depth / mask.rows;
  const has = (col: number, row: number): boolean =>
    col >= 0 &&
    row >= 0 &&
    col < mask.cols &&
    row < mask.rows &&
    mask.cells[row * mask.cols + col] === 1;
  let fill = '';
  let edge = '';
  for (let row = 0; row < mask.rows; row++) {
    for (let col = 0; col < mask.cols; col++) {
      if (!has(col, row)) continue;
      const x0 = col * w;
      const y0 = row * d;
      const x1 = x0 + w;
      const y1 = y0 + d;
      fill += `M${x0} ${y0}H${x1}V${y1}H${x0}Z`;
      if (!has(col, row - 1)) edge += `M${x0} ${y0}H${x1}`;
      if (!has(col, row + 1)) edge += `M${x0} ${y1}H${x1}`;
      if (!has(col - 1, row)) edge += `M${x0} ${y0}V${y1}`;
      if (!has(col + 1, row)) edge += `M${x1} ${y0}V${y1}`;
    }
  }
  return { fill, edge };
}
