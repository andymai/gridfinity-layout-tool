export const EXPLODE_GAP_MM = 10;

export function explodeOffsetMm(index: number, count: number): number {
  return (index - (count - 1) / 2) * EXPLODE_GAP_MM;
}
