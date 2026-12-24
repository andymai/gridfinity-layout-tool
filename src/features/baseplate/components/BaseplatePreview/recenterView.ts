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

/** What stands on the floor of the scene. A single plate has no stride. */
interface StackHeights {
  readonly heightMm: number;
  readonly strideMm: number;
  /** Where a cut from above is, or null without one. */
  readonly topCutMm: number | null;
}

/**
 * Where a view that looks at this height looks after its stack has moved apart or
 * together: a close-up at the same copy or at the face of a top cut, and any other view
 * at the middle again.
 */
export function followStack(
  lookAtMm: number,
  before: StackHeights,
  after: StackHeights,
  closeUp: boolean
): number {
  if (before.heightMm === after.heightMm && before.strideMm === after.strideMm) return lookAtMm;
  if (!closeUp) return lookAtMm + (after.heightMm - before.heightMm) / 2;
  if (before.topCutMm !== null && after.topCutMm !== null) {
    return Math.min(lookAtMm + after.topCutMm - before.topCutMm, after.heightMm);
  }
  const copy = before.strideMm > 0 ? Math.max(0, Math.floor(lookAtMm / before.strideMm)) : 0;
  return Math.min(lookAtMm + copy * (after.strideMm - before.strideMm), after.heightMm);
}
