import { err, ok } from '@/core/result';
import type { Result } from '@/core/result';
import type { DrawerOutline, OutlineVertex } from '@/core/types';
import { arcGeometry, arcPointAt, BULGE_EPS } from './drawerOutlineGeometry';
import { filletOutline, unfilletOutline } from './filletOutline';
import { bulgeThroughPoint, isClockwise, reverseWinding } from './outlineLoop';

/** The most corners that a shape has as points. A rounded corner takes two vertices of the outline. */
export const OUTLINE_POINTS_MAX = 60;

// filletOutline cuts a radius down to this share of the shorter edge, with no word of it.
const MAX_EDGE_SHARE = 0.49;
// How far off its arc a `through` point can be. Past it, the half-circle cap moved the arc.
const THROUGH_TOLERANCE_MM = 0.1;

/** One corner of a drawer shape, in mm from the front left, in words that need no bulge. */
export interface OutlinePointSpec {
  readonly x: number;
  readonly y: number;
  /** Rounds this corner, between two straight edges. */
  readonly radius?: number;
  /** Bows the edge from this corner to the next one through this point. */
  readonly through?: { readonly x: number; readonly y: number };
}

const at = (point: { readonly x: number; readonly y: number }): string =>
  `(${point.x}, ${point.y})`;

const round = (mm: number): number => Math.round(mm * 100) / 100;

const curved = (vertex: OutlineVertex): boolean => Math.abs(vertex.bulge ?? 0) >= BULGE_EPS;

function largestRadius(prev: OutlineVertex, corner: OutlineVertex, next: OutlineVertex): number {
  const into = { x: corner.x - prev.x, y: corner.y - prev.y };
  const out = { x: next.x - corner.x, y: next.y - corner.y };
  const turn = Math.abs(
    Math.atan2(into.x * out.y - into.y * out.x, into.x * out.x + into.y * out.y)
  );
  const room = Math.min(Math.hypot(into.x, into.y), Math.hypot(out.x, out.y)) * MAX_EDGE_SHARE;
  return room / Math.tan(turn / 2);
}

/** The outline that the points draw, in either direction, or what stops it. */
export function outlineFromPoints(
  points: readonly OutlinePointSpec[]
): Result<DrawerOutline, string> {
  const corners: OutlineVertex[] = points.map(({ x, y }) => ({ x, y }));
  const vertices: OutlineVertex[] = [];
  for (const [i, { through }] of points.entries()) {
    const start = corners[i];
    const end = corners[(i + 1) % corners.length];
    if (through === undefined) {
      vertices.push(start);
      continue;
    }
    const bulge = bulgeThroughPoint(corners, i, through.x, through.y);
    const arc = arcGeometry(start, end, bulge);
    if (
      arc !== null &&
      Math.abs(Math.hypot(through.x - arc.cx, through.y - arc.cy) - arc.r) > THROUGH_TOLERANCE_MM
    ) {
      return err(
        `The arc from ${at(start)} to ${at(end)} through ${at(through)} is more than half a circle. Split it into two arcs with a point between them.`
      );
    }
    vertices.push(arc === null ? start : { ...start, bulge });
  }
  for (const [i, { radius }] of points.entries()) {
    if (radius === undefined) continue;
    const prev = vertices[(i - 1 + vertices.length) % vertices.length];
    const corner = vertices[i];
    if (curved(prev) || curved(corner)) {
      return err(
        `The corner at ${at(corner)} has a radius, but an arc meets it. A radius needs a straight edge on both sides.`
      );
    }
    const largest = largestRadius(prev, corner, vertices[(i + 1) % vertices.length]);
    if (radius > largest) {
      return err(
        `The corner at ${at(corner)} takes a radius of at most ${Math.floor(largest * 10) / 10} mm, because its edges are too short for ${radius} mm. For a round end, draw an arc with through.`
      );
    }
  }
  const rounded = filletOutline(
    { vertices },
    points.map(({ radius }) => radius ?? 0)
  ).vertices;
  return ok({
    vertices: isClockwise(rounded) ? reverseWinding(rounded) : rounded,
    authoring: { kind: 'pen' },
  });
}

/** The corners of an outline as points, or null when it has more than a read carries. */
export function pointsOfOutline(outline: DrawerOutline): OutlinePointSpec[] | null {
  const { vertices, radii } = unfilletOutline(outline);
  if (vertices.length > OUTLINE_POINTS_MAX) return null;
  return vertices.map((vertex, i) => {
    const point = { x: round(vertex.x), y: round(vertex.y) };
    if (radii[i] > 0) return { ...point, radius: round(radii[i]) };
    const arc = arcGeometry(vertex, vertices[(i + 1) % vertices.length], vertex.bulge ?? 0);
    if (arc === null) return point;
    const middle = arcPointAt(arc, 0.5);
    return { ...point, through: { x: round(middle.x), y: round(middle.y) } };
  });
}
