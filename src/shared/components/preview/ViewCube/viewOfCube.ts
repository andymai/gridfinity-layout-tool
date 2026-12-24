import type { ThreeEvent } from '@react-three/fiber';
import type { CameraView } from '@/shared/utils/cameraPresets';

/** The view that a click on the cube asks for: of a face, an edge or a corner. */
export function viewOfCube({ face, eventObject }: ThreeEvent<MouseEvent>): CameraView {
  const { x, y, z } =
    eventObject.position.lengthSq() > 0 ? eventObject.position : (face?.normal ?? eventObject.up);
  if (x !== 0 || y !== 0) return [x, y, z];
  // Straight above or below, "up" needs a side to face.
  return z > 0 ? 'top' : [0, -0.01, -1];
}
