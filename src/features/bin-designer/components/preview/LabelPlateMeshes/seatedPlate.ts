import type { Object3D } from 'three';
import { Euler, Matrix4, Vector3 } from 'three';
import type { BinPart } from '@/features/bin-designer/utils/partRegions';
import { hasSocketAt } from '@/features/bin-designer/utils/partRegions';
import { MODEL_PART } from '@/shared/components/preview/cutView/viewAids';
import type { LabelPlateMeshData } from '@/shared/types/generation';
import { seatedPose } from './platePoses';

type PlateSocket = 'labelSlot' | 'labelTab' | 'cutout';

/** A slot holds its plate on edge. The sockets of a shadow board let theirs out upwards. */
export function plateSocket({ standing, slideZ }: LabelPlateMeshData): PlateSocket {
  if (standing) return 'labelSlot';
  return slideZ === undefined ? 'labelTab' : 'cutout';
}

interface PlateSeat {
  readonly socket: PlateSocket;
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

const seatOf = (plate: LabelPlateMeshData): PlateSeat => ({
  socket: plateSocket(plate),
  x: plate.seatX,
  y: plate.seatY,
  z: plate.seatZ,
});

/** `userData` for a plate in its socket, so that a click on it finds what it covers. */
export const seatedPlate = (plate: LabelPlateMeshData) => ({
  ...MODEL_PART,
  plateSeat: seatOf(plate),
});

export function plateSeatOf(object: Object3D): PlateSeat | null {
  const { plateSeat } = object.userData as { readonly plateSeat?: PlateSeat };
  return plateSeat ?? null;
}

/** The part whose socket is at the seat. Each cutout of a shadow board can have one. */
export const partAtSeat = (seat: PlateSeat, parts: readonly BinPart[]): BinPart | undefined =>
  parts.find(
    (part) => part.kind === seat.socket && (part.kind !== 'cutout' || hasSocketAt(part, seat))
  );

export const partUnderPlate = (
  plate: LabelPlateMeshData,
  parts: readonly BinPart[]
): BinPart | undefined => partAtSeat(seatOf(plate), parts);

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
