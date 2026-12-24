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

/**
 * Keeps the view on the middle of the plate when that moves. A view of another
 * place only follows the height.
 */
export function recenterView(view: OrbitView, from: Vector3, to: Vector3): void {
  if (view.target.distanceTo(from) < 1e-3) {
    view.target.copy(to);
  } else {
    const up = to.z - from.z;
    view.target.z += up;
    view.object.position.z += up;
  }
  view.update();
}
