import { GRIDFINITY_SPEC } from '@/shared/printSettings/gridfinityGeometry';
import { flattenOutline } from '@/shared/utils/drawerOutlineGeometry';
import type { DrawerOutline } from '@/core/types';

export interface GhostPlate {
  readonly width: number;
  readonly depth: number;
  readonly gridUnitMm: number;
  readonly gridUnitMmY: number;
  readonly paddingLeft: number;
  readonly paddingRight: number;
  readonly paddingFront: number;
  readonly paddingBack: number;
  /** Resolved plate-local perimeter, when the plate has one. */
  readonly outline?: DrawerOutline;
}

interface Point {
  readonly x: number;
  readonly y: number;
}

/**
 * Line-segment endpoints that trace a plate's slab: its perimeter at the bottom
 * and top faces, joined at each corner. Scene mm, with the pockets centered on
 * the origin. Plate-local mm run from 0 at the padded extent's front-left.
 */
export function ghostOutlinePositions(plate: GhostPlate): number[] {
  const gridW = plate.width * plate.gridUnitMm;
  const gridD = plate.depth * plate.gridUnitMmY;
  const slabW = plate.paddingLeft + gridW + plate.paddingRight;
  const slabD = plate.paddingFront + gridD + plate.paddingBack;
  const originX = -gridW / 2 - plate.paddingLeft;
  const originY = -gridD / 2 - plate.paddingFront;
  const height = GRIDFINITY_SPEC.BASEPLATE_HEIGHT;

  const corners: readonly Point[] = plate.outline?.vertices ?? [
    { x: 0, y: 0 },
    { x: slabW, y: 0 },
    { x: slabW, y: slabD },
    { x: 0, y: slabD },
  ];
  const ring = plate.outline === undefined ? corners : flattenOutline(plate.outline);

  const positions: number[] = [];
  const line = (a: Point, az: number, b: Point, bz: number): void => {
    positions.push(originX + a.x, originY + a.y, az, originX + b.x, originY + b.y, bz);
  };
  for (const z of [0, height]) {
    ring.forEach((point, i) => line(point, z, ring[(i + 1) % ring.length], z));
  }
  for (const corner of corners) line(corner, 0, corner, height);
  return positions;
}
