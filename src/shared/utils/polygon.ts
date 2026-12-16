interface XY {
  readonly x: number;
  readonly y: number;
}

/** Signed area of a closed ring: positive when it runs counter-clockwise with y up. */
export function signedArea(ring: readonly XY[]): number {
  let twice = 0;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    twice += a.x * b.y - b.x * a.y;
  }
  return twice / 2;
}

export function polygonArea(ring: readonly XY[]): number {
  return Math.abs(signedArea(ring));
}

/**
 * Whether `p` is inside the closed `ring`, by the even-odd rule. A square has
 * its left and bottom edges and not the other two, so a point on the line
 * between two cells is in one of them.
 */
export function pointInPolygon(p: XY, ring: readonly XY[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i];
    const b = ring[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) {
      inside = !inside;
    }
  }
  return inside;
}
