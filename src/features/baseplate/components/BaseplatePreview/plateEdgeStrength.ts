import type { Camera } from 'three';
import { Vector3 } from 'three';
import { mmPerPixel } from '@/shared/components/preview/cutView/cutRig';

/** Pixels for each millimeter at which the edges of a rail hide it, and at which it has room for them. */
const CROWDED = 1;
const ROOMY = 3;
const FAINTEST = 0.15;

const position = new Vector3();
const direction = new Vector3();

/**
 * Pixels for each millimeter where the camera looks at the ground, under the plates.
 * One place for all of them, or the pieces of a plate would differ at their seams.
 */
export function pxPerMm(camera: Camera, viewHeightPx: number): number {
  position.setFromMatrixPosition(camera.matrixWorld);
  camera.getWorldDirection(direction);
  const toGround = -position.z / direction.z;
  const toCenter = position.length();
  const distance = toGround > 0 ? Math.min(toGround, toCenter) : toCenter;
  return 1 / mmPerPixel(camera, position.addScaledVector(direction, distance), viewHeightPx);
}

/** Opacity of the edges on a plate drawn at this size. A line is one pixel wide at any size. */
export function plateEdgeStrength(px: number): number {
  const t = Math.min(1, Math.max(0, (px - CROWDED) / (ROOMY - CROWDED)));
  return FAINTEST + (1 - FAINTEST) * t * t * (3 - 2 * t);
}
