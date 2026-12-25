import type { Object3D } from 'three';

/** `userData` for the mesh of the bin itself, apart from its lid and other loose parts. */
export const BIN_BODY = { binBody: true } as const;

/** The same for one piece of a split bin. */
export const binPiece = (piece: string) => ({ ...BIN_BODY, piece });

export function isBinBody(object: Object3D): boolean {
  return object.userData.binBody === true;
}

/** Null for a bin in one piece. */
export function pieceOf(object: Object3D): string | null {
  const { piece } = object.userData as { readonly piece?: string };
  return piece ?? null;
}
