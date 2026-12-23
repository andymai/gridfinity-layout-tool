import type { OutlineVertex } from '@/core/types';
import { flattenOutline } from './drawerOutlineGeometry';
import { signedArea } from './polygon';

/** Whether the loop as drawn winds clockwise, so it needs reversing to store. */
export function isClockwise(vertices: readonly OutlineVertex[]): boolean {
  if (vertices.length < 3) return false;
  return signedArea(flattenOutline({ vertices: [...vertices] })) < 0;
}

/**
 * Reverse a loop's winding, keeping arcs on the same side of the perimeter.
 *
 * A bulge describes the segment leaving its vertex, so reversing the vertex
 * order also moves each bulge to a different segment; it has to travel to the
 * segment's new owner and flip sign, or every curve inverts. Drawn clockwise,
 * an outward bow would become an inward bite.
 */
export function reverseWinding(vertices: readonly OutlineVertex[]): OutlineVertex[] {
  const n = vertices.length;
  const out: OutlineVertex[] = [];
  for (let i = n - 1; i >= 0; i--) {
    // Reversed, the segment leaving vertex i is the one that arrived at it,
    // which the previous vertex owned.
    const bulge = vertices[(i - 1 + n) % n].bulge;
    const v: OutlineVertex = { x: vertices[i].x, y: vertices[i].y };
    out.push(bulge !== undefined && bulge !== 0 ? { ...v, bulge: -bulge } : v);
  }
  return out;
}

/**
 * Bulge for the arc from a segment's endpoints that actually passes through the
 * given point.
 *
 * Derived from the circle through the three points rather than from the
 * point's perpendicular offset alone: an offset-only formula ignores where
 * along the chord the pointer sits, so dragging a handle sideways produced a
 * curve that missed the cursor. Clamped to ±1 because the model caps arcs at a
 * half circle.
 */
export function bulgeThroughPoint(
  vertices: readonly OutlineVertex[],
  index: number,
  x: number,
  y: number
): number {
  return Math.min(Math.max(uncappedBulgeThroughPoint(vertices, index, x, y), -1), 1);
}

/** The bulge before the half-circle cap: past ±1, the arc through the point is longer than that. */
export function uncappedBulgeThroughPoint(
  vertices: readonly OutlineVertex[],
  index: number,
  x: number,
  y: number
): number {
  const a = vertices[index];
  const b = vertices[(index + 1) % vertices.length];
  // Circumcentre of a, p, b. The determinant is twice the signed triangle area,
  // so it vanishes exactly when the three are collinear — a straight segment.
  const ax = a.x - x;
  const ay = a.y - y;
  const bx = b.x - x;
  const by = b.y - y;
  const d = 2 * (ax * by - ay * bx);
  if (Math.abs(d) < 1e-12) return 0;
  const aLen = ax * ax + ay * ay;
  const bLen = bx * bx + by * by;
  const cx = x + (by * aLen - ay * bLen) / d;
  const cy = y + (ax * bLen - bx * aLen) / d;

  const angA = Math.atan2(a.y - cy, a.x - cx);
  const angB = Math.atan2(b.y - cy, b.x - cx);
  const angP = Math.atan2(y - cy, x - cx);
  const TAU = Math.PI * 2;
  const norm = (t: number): number => ((t % TAU) + TAU) % TAU;
  // Travel counter-clockwise from a to b; if the pointer is not on that arc,
  // the intended sweep is the clockwise one instead.
  const ccw = norm(angB - angA);
  const sweep = norm(angP - angA) <= ccw ? ccw : ccw - TAU;
  return Math.tan(sweep / 4);
}
