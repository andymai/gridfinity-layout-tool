import type { Object3D } from 'three';
import { Vector3 } from 'three';
import type { CameraDirection } from '@/shared/utils/cameraPresets';

interface OrbitView {
  readonly target: Vector3;
  readonly object: Pick<Object3D, 'position'>;
  update: () => void;
}

/** Moves the view along with something that it shows. */
export function shiftView(view: OrbitView, from: CameraDirection, to: CameraDirection): void {
  const way = new Vector3(...to).sub(new Vector3(...from));
  view.target.add(way);
  view.object.position.add(way);
  view.update();
}

/** Heights of what stands on the floor of the scene. A single plate has no stride. */
interface StackHeights {
  readonly middleMm: number;
  readonly strideMm: number;
}

/**
 * Where a view that looks at this height looks after the stack has changed: a close-up
 * at the same copy, and any other view at the middle again.
 */
export function followStack(
  lookAtMm: number,
  before: StackHeights,
  after: StackHeights,
  closeUp: boolean
): number {
  if (!closeUp) return lookAtMm + after.middleMm - before.middleMm;
  const copy = before.strideMm > 0 ? Math.max(0, Math.floor(lookAtMm / before.strideMm)) : 0;
  return lookAtMm + copy * (after.strideMm - before.strideMm);
}
