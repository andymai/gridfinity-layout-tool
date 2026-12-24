/**
 * Pure geometry for the 3D measuring tool (#3696).
 *
 * Works directly on the worker's mesh arrays rather than on a Three.js object,
 * so the picking, the snapping and the thickness probe are all testable without
 * a renderer, and so the tool adds nothing to the preview scene. That second
 * point is not cosmetic: `exportPreviewGlb` merges every visible `Mesh` it
 * walks, so an off-scene copy of the bin kept purely for raycasting would end
 * up in published community models.
 *
 * Snapping targets CREASE EDGES, not tessellation edges. `generation.mesh
 * .edgeVertices` is the worker's dihedral crease set, which is exactly the
 * model's real edges, so a corner of a compartment divider is a snap target
 * while the arbitrary diagonal across a flat wall is not. It also means
 * divider snapping needs no separate model: dividers are part of the solid, so
 * their edges are already in there.
 */

import { cutOutline } from '@/shared/components/preview/cutView/cutOutline';
import type { CutPlaneEquation } from '@/shared/components/preview/cutView/cutPlacement';
import { sideOfCut } from '@/shared/components/preview/cutView/cutPlacement';

export interface Vec3 {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/** What a snapped point landed on. Vertex beats edge beats bare surface. */
export type MeasureSnapKind = 'vertex' | 'edge' | 'surface';

export interface MeasurePoint extends Vec3 {
  readonly kind: MeasureSnapKind;
}

export interface MeasureResult {
  /** Straight-line distance in mm. */
  readonly distance: number;
  readonly dx: number;
  readonly dy: number;
  readonly dz: number;
}

export interface TriangleHit {
  readonly point: Vec3;
  /** Distance along the ray from its origin. */
  readonly distance: number;
  /** Unit face normal, oriented by winding (not flipped toward the ray). */
  readonly normal: Vec3;
  /** Its place in the list of triangles. On the face of a cut, that of the next one behind. */
  readonly triangle: number;
}

/** Rays that start exactly on a surface re-hit the triangle they left. */
const RAY_EPSILON_MM = 1e-4;

/** Faces or edges that touch can be this far apart. */
const TOUCHING_MM = 1e-3;

/** Faces that two solids share have the same coordinates, so only rounding is between them. */
const SAME_PLACE_MM = 1e-6;

/** Denominator below which a ray is treated as parallel to the triangle. */
const PARALLEL_EPSILON = 1e-12;

export function measureBetween(a: Vec3, b: Vec3): MeasureResult {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const dz = b.z - a.z;
  return { distance: Math.sqrt(dx * dx + dy * dy + dz * dz), dx, dy, dz };
}

/** Nearest point on segment [a, b] to p, clamped to the segment's ends. */
export function nearestPointOnSegment3(p: Vec3, a: Vec3, b: Vec3): Vec3 {
  const t = Math.min(1, Math.max(0, alongLine(p, a, b)));
  return pointBetween(a, b, t);
}

function alongLine(p: Vec3, a: Vec3, b: Vec3): number {
  const lenSq = distanceSq(a, b);
  if (lenSq === 0) return 0;
  const [dx, dy, dz] = [b.x - a.x, b.y - a.y, b.z - a.z];
  return ((p.x - a.x) * dx + (p.y - a.y) * dy + (p.z - a.z) * dz) / lenSq;
}

function pointBetween(a: Vec3, b: Vec3, t: number): Vec3 {
  return { x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y), z: a.z + t * (b.z - a.z) };
}

function between(a: Vec3, b: Vec3): Vec3 {
  return { x: b.x - a.x, y: b.y - a.y, z: b.z - a.z };
}

function dot(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

/** Null where the two are the same spot of an outline. */
function directionTo(a: Vec3, b: Vec3): Vec3 | null {
  const length = Math.sqrt(distanceSq(a, b));
  if (length < TOUCHING_MM) return null;
  const { x, y, z } = between(a, b);
  return { x: x / length, y: y / length, z: z / length };
}

function distanceSq(a: Vec3, b: Vec3): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  const dz = a.z - b.z;
  return dx * dx + dy * dy + dz * dz;
}

/**
 * Snap a raw surface hit onto the model's crease edges.
 *
 * Resolved by KIND first and distance second: an endpoint inside the tolerance
 * always wins over a nearer spot along an edge. Without that a corner would be
 * unreachable, since every point of an edge is zero distance from that edge and
 * the two edges meeting at a corner would each swallow it.
 *
 * `edgeVertices` is the flat `[ax,ay,az, bx,by,bz, ...]` segment list the
 * worker ships. A null or short array leaves the hit unsnapped rather than
 * failing, which is what a draft mesh mid-generation looks like.
 *
 * `kept` drops what a cut hides: only the half that its normal points at counts.
 */
export function snapToCreaseEdges(
  hit: Vec3,
  edgeVertices: ArrayLike<number> | null,
  toleranceMm: number,
  kept: CutPlaneEquation | null = null
): MeasurePoint {
  const free: MeasurePoint = { ...hit, kind: 'surface' };
  if (!edgeVertices || edgeVertices.length < 6 || toleranceMm <= 0) return free;

  const tolSq = toleranceMm * toleranceMm;
  let bestVertex: Vec3 | null = null;
  let bestVertexSq = tolSq;
  let bestEdge: Vec3 | null = null;
  let bestEdgeSq = tolSq;

  for (let i = 0; i + 5 < edgeVertices.length; i += 6) {
    let a: Vec3 = { x: edgeVertices[i], y: edgeVertices[i + 1], z: edgeVertices[i + 2] };
    let b: Vec3 = { x: edgeVertices[i + 3], y: edgeVertices[i + 4], z: edgeVertices[i + 5] };
    if (kept) {
      const sideA = sideOfCut(kept, a);
      const sideB = sideOfCut(kept, b);
      if (sideA < 0 && sideB < 0) continue;
      if (sideA < 0 || sideB < 0) {
        const t = sideA / (sideA - sideB);
        const onCut: Vec3 = {
          x: a.x + (b.x - a.x) * t,
          y: a.y + (b.y - a.y) * t,
          z: a.z + (b.z - a.z) * t,
        };
        if (sideA < 0) a = onCut;
        else b = onCut;
      }
    }

    const da = distanceSq(hit, a);
    if (da < bestVertexSq) {
      bestVertexSq = da;
      bestVertex = a;
    }
    const db = distanceSq(hit, b);
    if (db < bestVertexSq) {
      bestVertexSq = db;
      bestVertex = b;
    }

    // Skip the projection once a vertex is already in range: the loop still has
    // to run for the remaining endpoints, but the segment work is the
    // expensive half and it cannot change the answer.
    if (bestVertex === null) {
      const p = nearestPointOnSegment3(hit, a, b);
      const dp = distanceSq(hit, p);
      if (dp < bestEdgeSq) {
        bestEdgeSq = dp;
        bestEdge = p;
      }
    }
  }

  if (bestVertex) return { ...bestVertex, kind: 'vertex' };
  if (bestEdge) return { ...bestEdge, kind: 'edge' };
  return free;
}

/**
 * Nearest ray/triangle intersection over a whole mesh, Möller-Trumbore.
 *
 * Two-sided deliberately: the thickness probe fires from inside the material
 * and has to register the far wall, which a front-facing test would cull. That
 * also means the primary pick can hit an interior face through an opening,
 * which is correct for measuring a cavity.
 *
 * `minDistance` skips the surface a ray was launched from. Pass
 * {@link RAY_EPSILON_MM} or more whenever the origin sits on the mesh.
 */
export function raycastTriangles(
  origin: Vec3,
  direction: Vec3,
  vertices: ArrayLike<number> | null,
  indices: ArrayLike<number> | null,
  minDistance = 0
): TriangleHit | null {
  return nearestHit(hitsAlong(origin, direction, vertices, indices, minDistance));
}

function nearestHit(hits: readonly TriangleHit[]): TriangleHit | null {
  return hits.reduce<TriangleHit | null>(
    (best, hit) => (best && best.distance <= hit.distance ? best : hit),
    null
  );
}

function leaves({ normal }: TriangleHit, direction: Vec3): boolean {
  return dot(normal, direction) > 0;
}

/** Every triangle that a ray goes through, in no order. */
function hitsAlong(
  origin: Vec3,
  direction: Vec3,
  vertices: ArrayLike<number> | null,
  indices: ArrayLike<number> | null,
  minDistance: number
): readonly TriangleHit[] {
  if (!vertices || vertices.length < 9) return [];

  const triangleCount = indices ? indices.length / 3 : vertices.length / 9;
  const hits: TriangleHit[] = [];

  for (let t = 0; t < triangleCount; t++) {
    const i0 = (indices ? indices[t * 3] : t * 3) * 3;
    const i1 = (indices ? indices[t * 3 + 1] : t * 3 + 1) * 3;
    const i2 = (indices ? indices[t * 3 + 2] : t * 3 + 2) * 3;

    const e1x = vertices[i1] - vertices[i0];
    const e1y = vertices[i1 + 1] - vertices[i0 + 1];
    const e1z = vertices[i1 + 2] - vertices[i0 + 2];
    const e2x = vertices[i2] - vertices[i0];
    const e2y = vertices[i2 + 1] - vertices[i0 + 1];
    const e2z = vertices[i2 + 2] - vertices[i0 + 2];

    const px = direction.y * e2z - direction.z * e2y;
    const py = direction.z * e2x - direction.x * e2z;
    const pz = direction.x * e2y - direction.y * e2x;
    const det = e1x * px + e1y * py + e1z * pz;
    if (det > -PARALLEL_EPSILON && det < PARALLEL_EPSILON) continue;

    const invDet = 1 / det;
    const tx = origin.x - vertices[i0];
    const ty = origin.y - vertices[i0 + 1];
    const tz = origin.z - vertices[i0 + 2];

    const u = (tx * px + ty * py + tz * pz) * invDet;
    if (u < 0 || u > 1) continue;

    const qx = ty * e1z - tz * e1y;
    const qy = tz * e1x - tx * e1z;
    const qz = tx * e1y - ty * e1x;

    const v = (direction.x * qx + direction.y * qy + direction.z * qz) * invDet;
    if (v < 0 || u + v > 1) continue;

    const distance = (e2x * qx + e2y * qy + e2z * qz) * invDet;
    if (distance <= minDistance) continue;

    const nx = e1y * e2z - e1z * e2y;
    const ny = e1z * e2x - e1x * e2z;
    const nz = e1x * e2y - e1y * e2x;
    const nLen = Math.hypot(nx, ny, nz) || 1;

    hits.push({
      point: {
        x: origin.x + direction.x * distance,
        y: origin.y + direction.y * distance,
        z: origin.z + direction.z * distance,
      },
      distance,
      normal: { x: nx / nLen, y: ny / nLen, z: nz / nLen },
      triangle: t,
    });
  }

  return hits;
}

export interface CutModelHit extends TriangleHit {
  /** On the flat face of the cut rather than on a surface of the model. */
  readonly onCut: boolean;
}

/** The first thing a ray meets on a model that a plane has cut open. */
export function raycastCutModel(
  origin: Vec3,
  direction: Vec3,
  vertices: ArrayLike<number> | null,
  indices: ArrayLike<number> | null,
  plane: CutPlaneEquation
): CutModelHit | null {
  const { normal } = plane;
  const from = sideOfCut(plane, origin);
  const speed = direction.x * normal.x + direction.y * normal.y + direction.z * normal.z;
  const toPlane = speed === 0 ? -1 : -from / speed;

  if (from >= 0) {
    const hit = raycastTriangles(origin, direction, vertices, indices);
    if (!hit || (toPlane > 0 && hit.distance > toPlane)) return null;
    return { ...hit, onCut: false };
  }
  if (toPlane <= 0) return null;
  const point: Vec3 = {
    x: origin.x + direction.x * toPlane,
    y: origin.y + direction.y * toPlane,
    z: origin.z + direction.z * toPlane,
  };
  const hits = hitsAlong(point, direction, vertices, indices, RAY_EPSILON_MM);
  const next = nearestHit(hits);
  if (!next) return null;
  // At a seam between two solids, the ray leaves one where it enters the other.
  const fromInside = hits.some(
    (hit) => hit.distance - next.distance < SAME_PLACE_MM && leaves(hit, direction)
  );
  if (!fromInside) return { ...next, distance: toPlane + next.distance, onCut: false };
  return {
    point,
    distance: toPlane,
    normal: { x: -normal.x, y: -normal.y, z: -normal.z },
    triangle: next.triangle,
    onCut: true,
  };
}

/** The outline of the cut, as segments that `snapToCreaseEdges` takes. */
export function cutEdges(
  vertices: ArrayLike<number>,
  indices: ArrayLike<number> | null,
  plane: CutPlaneEquation
): Float32Array {
  return cutOutline(vertices, indices, plane);
}

interface Segment {
  readonly a: Vec3;
  readonly b: Vec3;
}

/**
 * Thickness of the material at a point on the cut, straight across from the nearest
 * spot on its outline. In an inner corner that spot faces a whole wedge of
 * directions, and the shortest way across counts.
 */
export function thicknessOnCut(
  point: Vec3,
  edges: ArrayLike<number>,
  plane: CutPlaneEquation
): { readonly from: MeasurePoint; readonly to: MeasurePoint } | null {
  const outline: Segment[] = [];
  for (let i = 0; i + 5 < edges.length; i += 6) {
    outline.push({
      a: { x: edges[i], y: edges[i + 1], z: edges[i + 2] },
      b: { x: edges[i + 3], y: edges[i + 4], z: edges[i + 5] },
    });
  }
  const from = nearestSpot(point, outline);
  const straight = from && directionTo(from, point);
  if (!straight) return null;

  let thickness = Infinity;
  let across = straight;
  for (const way of [straight, ...waysFromCorner(from, outline)]) {
    const distance = distanceAcross(from, way, outline, plane.normal);
    if (distance >= thickness) continue;
    thickness = distance;
    across = way;
  }
  if (thickness === Infinity) return null;
  const to: Vec3 = {
    x: from.x + across.x * thickness,
    y: from.y + across.y * thickness,
    z: from.z + across.z * thickness,
  };
  return { from: { ...from, kind: 'surface' }, to: { ...to, kind: 'surface' } };
}

function nearestSpot(
  point: Vec3,
  outline: readonly Segment[],
  counts: (spot: Vec3) => boolean = () => true
): Vec3 | null {
  let nearest: Vec3 | null = null;
  let nearestSq = Infinity;
  for (const { a, b } of outline) {
    const spot = nearestPointOnSegment3(point, a, b);
    const spotSq = distanceSq(point, spot);
    if (spotSq >= nearestSq || !counts(spot)) continue;
    nearest = spot;
    nearestSq = spotSq;
  }
  return nearest;
}

/**
 * Where the shortest way across from an inner corner can go: along the normal of
 * either edge, or to the nearest spot between the two. None for a spot along an edge.
 */
function waysFromCorner(corner: Vec3, outline: readonly Segment[]): readonly Vec3[] {
  const arms = outline
    .map(({ a, b }) => {
      if (distanceSq(corner, a) < TOUCHING_MM ** 2) return directionTo(a, b);
      return distanceSq(corner, b) < TOUCHING_MM ** 2 ? directionTo(b, a) : null;
    })
    .filter((arm) => arm !== null);
  if (arms.length !== 2) return [];
  const [first, second] = arms;
  const facing = nearestSpot(corner, outline, (spot) => {
    const way = directionTo(corner, spot);
    return way !== null && dot(way, first) <= 0 && dot(way, second) <= 0;
  });
  return [
    facing && directionTo(corner, facing),
    normalAwayFrom(first, second),
    normalAwayFrom(second, first),
  ].filter((way) => way !== null);
}

/** The direction square to `arm` that points away from `other`. Null for a straight line. */
function normalAwayFrom(arm: Vec3, other: Vec3): Vec3 | null {
  const shared = dot(arm, other);
  return directionTo(other, { x: arm.x * shared, y: arm.y * shared, z: arm.z * shared });
}

/** How far from a spot on the outline the material goes in one direction. */
function distanceAcross(from: Vec3, way: Vec3, outline: readonly Segment[], normal: Vec3): number {
  const aside: Vec3 = {
    x: normal.y * way.z - normal.z * way.y,
    y: normal.z * way.x - normal.x * way.z,
    z: normal.x * way.y - normal.y * way.x,
  };
  let nearest = Infinity;
  for (const { a, b } of outline) {
    const [startAside, endAside] = [dot(between(from, a), aside), dot(between(from, b), aside)];
    const width = startAside - endAside;
    if (Math.abs(width) < PARALLEL_EPSILON) continue;
    const t = startAside / width;
    // A way across can end in a corner, which both of its edges may miss by a rounding error.
    if (t < -1e-6 || t > 1 + 1e-6) continue;
    const distance = dot(between(from, pointBetween(a, b, t)), way);
    if (distance > TOUCHING_MM && distance < nearest) nearest = distance;
  }
  return nearest;
}

/**
 * Wall thickness at a surface hit: fire into the material along the inward
 * normal and take the far surface.
 *
 * Returns `null` when the ray leaves without hitting anything, which is a real
 * answer rather than a failure: it means the pick was on a face with nothing
 * behind it along its own normal, so there is no thickness to report.
 */
export function probeThickness(
  hit: Vec3,
  faceNormal: Vec3,
  viewDirection: Vec3,
  vertices: ArrayLike<number> | null,
  indices: ArrayLike<number> | null
): { readonly from: MeasurePoint; readonly to: MeasurePoint; readonly thickness: number } | null {
  // Winding does not tell us which side the camera is on, so orient the normal
  // against the view ray: the surface we clicked faces the camera by
  // definition, and "into the material" is the other way.
  const facing =
    faceNormal.x * viewDirection.x +
    faceNormal.y * viewDirection.y +
    faceNormal.z * viewDirection.z;
  const sign = facing > 0 ? 1 : -1;
  const inward: Vec3 = { x: faceNormal.x * sign, y: faceNormal.y * sign, z: faceNormal.z * sign };

  const hits = hitsAlong(hit, inward, vertices, indices, RAY_EPSILON_MM);
  const isSeam = (at: TriangleHit): boolean =>
    hits.some(
      (other) =>
        Math.abs(other.distance - at.distance) < TOUCHING_MM &&
        leaves(other, inward) !== leaves(at, inward)
    );
  const far = nearestHit(hits.filter((at) => !isSeam(at)));
  if (!far) return null;

  return {
    from: { ...hit, kind: 'surface' },
    to: { ...far.point, kind: 'surface' },
    thickness: far.distance,
  };
}
