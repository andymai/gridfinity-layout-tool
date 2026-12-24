import type { Object3D, Vector3 } from 'three';

interface OrbitView {
  readonly target: Vector3;
  readonly object: Pick<Object3D, 'position'>;
  update: () => void;
}

/**
 * Keeps the view on the middle of the plate when that moves. A view of another
 * place, such as a cut or a panned one, only follows the height.
 */
export function recenterView(view: OrbitView, from: Vector3, to: Vector3): void {
  if (Math.hypot(view.target.x - from.x, view.target.y - from.y) < 1e-3) {
    view.target.copy(to);
  } else {
    const up = to.z - from.z;
    view.target.z += up;
    view.object.position.z += up;
  }
  view.update();
}
