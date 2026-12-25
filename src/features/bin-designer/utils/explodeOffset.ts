export const EXPLODE_GAP_MM = 10;

export function explodeOffsetMm(index: number, count: number): number {
  return (index - (count - 1) / 2) * EXPLODE_GAP_MM;
}

/** Both are counted from 1, as in the piece's label. */
interface PiecePlace {
  readonly col: number;
  readonly row: number;
}

/** How far each piece stands from its place in the whole bin, in mm. */
export function pieceShifts(
  pieces: readonly PiecePlace[],
  apart: boolean
): readonly (readonly [x: number, y: number])[] {
  if (!apart) return pieces.map(() => [0, 0]);
  const cols = Math.max(0, ...pieces.map(({ col }) => col));
  const rows = Math.max(0, ...pieces.map(({ row }) => row));
  return pieces.map(({ col, row }) => [
    explodeOffsetMm(col - 1, cols),
    explodeOffsetMm(row - 1, rows),
  ]);
}
