import { err, ok } from '@/core/result';
import type { Result } from '@/core/result';
import type { Cutout } from '@/shared/types/bin';
import { expandCutoutArray } from '@/shared/utils/cutoutArray';
import { cutoutOutlineRing } from '@/shared/utils/cutoutOutline';
import { polygonBoxFromAcrossFlats } from '@/shared/utils/cutoutPolygon';

const EDGE_MM = 1e-6;
const round = (mm: number): number => Math.round(mm * 100) / 100;

interface Floor {
  readonly width: number;
  readonly depth: number;
}

/** How far the outline of the pocket, turned and with each copy of a repeat, reaches past the floor. */
function overhang(pocket: Cutout, floor: Floor): number {
  let past = 0;
  for (const copy of expandCutoutArray(pocket)) {
    for (const [x, y] of cutoutOutlineRing(copy) ?? []) {
      past = Math.max(past, -x, -y, x - floor.width, y - floor.depth);
    }
  }
  return past;
}

/**
 * The update that the Sides field writes for a polygon: a regular polygon of
 * the same depth, about the same middle. A reason comes back when the wider
 * polygon would reach further past the floor than the pocket does now.
 */
export function sidesUpdate(
  pocket: Cutout,
  sides: number,
  floor: Floor
): Result<Partial<Cutout>, string> {
  const { width } = polygonBoxFromAcrossFlats(sides, pocket.depth);
  const update = { sides, x: pocket.x + (pocket.width - width) / 2, width };
  const past = overhang({ ...pocket, ...update }, floor);
  if (past > EDGE_MM && past > overhang(pocket, floor) + EDGE_MM) {
    return err(
      `With ${sides} sides the polygon is ${round(width)} mm wide, and it would reach ${round(past)} mm past the floor. Move it or make it smaller first.`
    );
  }
  return ok(update);
}
