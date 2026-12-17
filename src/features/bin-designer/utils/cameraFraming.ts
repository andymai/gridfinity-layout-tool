/**
 * Shared camera framing utilities for bin thumbnail capture.
 *
 * Used by both the live preview capture (thumbnail.ts) and the
 * offscreen regenerator (thumbnailRegenerator.ts).
 */

import { GRIDFINITY } from '@/features/bin-designer/constants/gridfinity';
import { CAMERA_PRESETS, sphereFramingDistance } from '@/shared/utils/cameraPresets';
import type { CameraPreset } from '@/shared/utils/cameraPresets';

/**
 * Normalized camera direction as a plain {x,y,z}. Kept three-free (not a
 * THREE.Vector3) so this module, pulled by the eagerly-reachable thumbnail
 * regenerator, doesn't drag three core onto first paint. Construct a Vector3
 * from it at the (three-loaded) call site.
 */
export type CameraDirection = Readonly<{ x: number; y: number; z: number }>;

function directionOf(preset: CameraPreset): CameraDirection {
  const [x, y, z] = CAMERA_PRESETS[preset];
  const len = Math.hypot(x, y, z);
  return { x: x / len, y: y / len, z: z / len };
}

export const ISOMETRIC_DIRECTION = directionOf('isometric');
export const FRONT_DIRECTION = directionOf('front');
export const SIDE_DIRECTION = directionOf('side');
export const TOP_DIRECTION = directionOf('top');
/** The top preset seen from below. It keeps that preset's tilt, so that "up" stays defined. */
export const UNDERSIDE_DIRECTION: CameraDirection = {
  x: TOP_DIRECTION.x,
  y: TOP_DIRECTION.y,
  z: -TOP_DIRECTION.z,
};

/**
 * Calculate ideal camera distance to frame a bin at a given FOV.
 *
 * Computes the bounding sphere of the bin's outer dimensions and returns
 * the camera distance needed to fill the viewport by FRAME_FILL fraction.
 */
export function calculateIdealDistance(
  width: number,
  depth: number,
  height: number,
  fov: number,
  gridUnitMm: number = GRIDFINITY.GRID_SIZE,
  heightUnitMm: number = GRIDFINITY.HEIGHT_UNIT,
  // Y-axis pitch for non-square grids; defaults to the X pitch (square).
  gridUnitMmY: number = gridUnitMm
): number {
  const outerW = width * gridUnitMm;
  const outerD = depth * gridUnitMmY;
  const totalH = height * heightUnitMm;

  return sphereFramingDistance(Math.hypot(outerW, outerD, totalH) / 2, fov);
}
