import type { Object3D } from 'three';

/** `userData` for the mesh of the bin itself, apart from its lid and other loose parts. */
export const BIN_BODY = { binBody: true } as const;

export function isBinBody(object: Object3D): boolean {
  return object.userData.binBody === true;
}
