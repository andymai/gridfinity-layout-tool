import type { Camera, Vector3 } from 'three';
import { isParallel } from '@/shared/utils/cameraProjection';
import type { CutBox, CutFrame, CutPlacement } from './cutPlacement';
import { cutOffset, cutPlane, cutRange, sideOfCut } from './cutPlacement';

/**
 * Whether a camera has the face of a cut behind it. `reach` is the box of what the cut
 * can go through, and `at` where the camera stands or will stand. A parallel view also
 * shows what is behind its camera.
 */
export function isPastCut(
  camera: Camera,
  cut: CutPlacement,
  { body, start }: CutFrame,
  reach: CutBox,
  at: Vector3 = camera.position
): boolean {
  if (isParallel(camera)) return false;
  const offset = cutOffset(cut, body, cutRange(cut.axis, body, reach), start);
  return sideOfCut(cutPlane(cut, body, offset), at) >= 0;
}
