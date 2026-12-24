import { Box3, BoxGeometry } from 'three';

/**
 * What the pointer meets of a piece: its whole footprint, so that a pocket counts too,
 * and as high as the piece, so that either half of a cut keeps some of it. A ray can
 * come in through the half that is gone, so draw this double-sided.
 */
export function pieceHitBox(vertices: Float32Array, widthMm: number, depthMm: number): BoxGeometry {
  const { min, max } = new Box3().setFromArray(vertices);
  return new BoxGeometry(widthMm, depthMm, max.z - min.z).translate(0, 0, (min.z + max.z) / 2);
}
