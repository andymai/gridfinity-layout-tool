import type { Object3D, Raycaster } from 'three';

const NAME = 'cut-handle';

/** Marks what a press on the handle of a cut has to hit. */
export const CUT_HANDLE = { name: NAME } as const;

/** Whether an aimed ray meets the handle of a cut, which shows in front of the model and takes presses there. */
export function isOnCutHandle(scene: Object3D, raycaster: Raycaster): boolean {
  const handle = scene.getObjectByName(NAME);
  return handle?.parent?.visible === true && raycaster.intersectObject(handle, false).length > 0;
}
