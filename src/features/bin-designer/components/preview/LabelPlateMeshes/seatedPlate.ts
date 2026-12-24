import type { Object3D } from 'three';
import { Euler, Matrix4, Vector3 } from 'three';
import { MODEL_PART } from '@/shared/components/preview/cutView/viewAids';
import type { LabelPlateMeshData } from '@/shared/types/generation';
import { seatedPose } from './platePoses';

/** The key of the part of the bin that holds a plate. */
type PlateSocket = 'labelSlot' | 'labelTab' | 'cutout';

/** A slot holds its plate on edge. The sockets of a shadow board let theirs out upwards. */
export function plateSocket({ standing, slideZ }: LabelPlateMeshData): PlateSocket {
  if (standing) return 'labelSlot';
  return slideZ === undefined ? 'labelTab' : 'cutout';
}

/** `userData` for a plate in its socket, so that a click on it finds what it covers. */
export const seatedPlate = (plate: LabelPlateMeshData) => ({
  ...MODEL_PART,
  plateSocket: plateSocket(plate),
});

export function socketUnder(object: Object3D): string | null {
  const socket: unknown = object.userData.plateSocket;
  return typeof socket === 'string' ? socket : null;
}

/** A seated plate in the frame of the bin's mesh. */
export function seatedMesh(
  plate: LabelPlateMeshData,
  slideMm: number
): { readonly vertices: Float32Array; readonly indices: Uint32Array } {
  const { position, yawDeg, pitchDeg } = seatedPose(plate, slideMm);
  const turn = new Euler((pitchDeg * Math.PI) / 180, 0, (yawDeg * Math.PI) / 180, 'ZYX');
  const place = new Matrix4().makeRotationFromEuler(turn).setPosition(...position);
  const vertices = Float32Array.from(plate.vertices);
  const corner = new Vector3();
  for (let i = 0; i < vertices.length; i += 3) {
    corner.fromArray(vertices, i).applyMatrix4(place).toArray(vertices, i);
  }
  return { vertices, indices: plate.indices };
}
