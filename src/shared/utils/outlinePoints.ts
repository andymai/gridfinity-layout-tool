import { err, ok } from '@/core/result';
import type { Result } from '@/core/result';
import type { DrawerOutline, OutlineVertex } from '@/core/types';
import { arcGeometry, arcPointAt, BULGE_EPS } from './drawerOutlineGeometry';
import { filletOutline, unfilletOutline } from './filletOutline';
import { isClockwise, reverseWinding, uncappedBulgeThroughPoint } from './outlineLoop';

/** The most corners that a shape has as points. A rounded corner takes two vertices of the outline. */
export const OUTLINE_POINTS_MAX = 60;

// filletOutline cuts a radius down to this share of the shorter edge, with no word of it.
const MAX_EDGE_SHARE = 0.49;
// A half circle has a bulge of 1. Points in rounded mm can put one a little past it.
const HALF_CIRCLE_BULGE = 1.01;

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

/** Whether a point on the line through `a` and `b` stands between them. */
const between = (a: OutlinePointSpec, point: OutlinePointSpec, b: OutlinePointSpec): boolean =>
  (point.x - a.x) * (point.x - b.x) + (point.y - a.y) * (point.y - b.y) <= 0;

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
    const uncapped = uncappedBulgeThroughPoint(corners, i, through.x, through.y);
    if (Math.abs(uncapped) > HALF_CIRCLE_BULGE) {
      return err(
        `The arc from ${at(start)} to ${at(end)} through ${at(through)} is more than half a circle. Split it into two arcs with a point between them.`
      );
    }
    const bulge = Math.min(Math.max(uncapped, -1), 1);
    const arc = arcGeometry(start, end, bulge);
    if (arc === null && !between(start, through, end)) {
      return err(
        `The point ${at(through)} is in line with ${at(start)} and ${at(end)} but not between them, so no arc goes through it. Move it to one side, or leave through out for a straight edge.`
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
  const filleted = filletOutline(
    { vertices },
    points.map(({ radius }) => radius ?? 0)
  ).vertices;
  return ok({
    vertices: isClockwise(filleted) ? reverseWinding(filleted) : filleted,
    authoring: { kind: 'pen' },
  });
}

interface Corner {
  readonly vertex: OutlineVertex;
  readonly radius: number;
}

const rounded = ({ x, y }: OutlineVertex): OutlineVertex => ({ x: round(x), y: round(y) });

/** The two ends of a round corner, joined by its arc. */
function arcEnds(prev: OutlineVertex, corner: Corner, next: OutlineVertex): Corner[] {
  const { vertex, radius } = corner;
  const into = { x: vertex.x - prev.x, y: vertex.y - prev.y };
  const out = { x: next.x - vertex.x, y: next.y - vertex.y };
  const turn = Math.atan2(into.x * out.y - into.y * out.x, into.x * out.x + into.y * out.y);
  const setback = radius * Math.tan(Math.abs(turn) / 2);
  const back = setback / Math.hypot(into.x, into.y);
  const on = setback / Math.hypot(out.x, out.y);
  return [
    {
      vertex: {
        x: vertex.x - into.x * back,
        y: vertex.y - into.y * back,
        bulge: Math.tan(turn / 4),
      },
      radius: 0,
    },
    { vertex: { x: vertex.x + out.x * on, y: vertex.y + out.y * on }, radius: 0 },
  ];
}

/**
 * The corners of an outline as points that `outlineFromPoints` takes, or null
 * when it has more than a read carries. The shape editor and an import allow a
 * larger radius than a point takes, so such a corner reads as an arc.
 */
export function pointsOfOutline(outline: DrawerOutline): OutlinePointSpec[] | null {
  const { vertices, radii } = unfilletOutline(outline);
  const corners: Corner[] = vertices.map((vertex, i) => ({ vertex, radius: radii[i] }));
  const near = (i: number): OutlineVertex => corners[(i + corners.length) % corners.length].vertex;
  for (;;) {
    const tooRound = corners.findIndex(
      ({ vertex, radius }, i) =>
        radius > 0 &&
        round(radius) > largestRadius(rounded(near(i - 1)), rounded(vertex), rounded(near(i + 1)))
    );
    if (tooRound < 0) break;
    const ends = arcEnds(near(tooRound - 1), corners[tooRound], near(tooRound + 1));
    corners.splice(tooRound, 1, ...ends);
  }
  if (corners.length > OUTLINE_POINTS_MAX) return null;
  return corners.map(({ vertex, radius }, i) => {
    const point = { x: round(vertex.x), y: round(vertex.y) };
    if (radius > 0) return { ...point, radius: round(radius) };
    const arc = arcGeometry(vertex, near(i + 1), vertex.bulge ?? 0);
    if (arc === null) return point;
    const middle = arcPointAt(arc, 0.5);
    return { ...point, through: { x: round(middle.x), y: round(middle.y) } };
  });
}
