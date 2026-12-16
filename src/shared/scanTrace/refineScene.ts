/**
 * Folding a tap-prompted segmenter's outline into a scene of auto-found tools.
 *
 * The colour segmenter finds the tools; the model, prompted inside one of
 * them, usually draws it better. A pass the app seeded itself is taken only
 * when it agrees with the outline it was seeded in, since a model that
 * grabbed the whole sheet or a neighbour would replace a good outline with a
 * wrong one. A tap is the user's own call and always lands. Either way, any
 * other outline mostly inside the new one was a piece of the same tool, split
 * where the colour segmenter lost a thin joint, and goes with it.
 *
 * Agreement is measured against the redrawn outline, never the model's raw
 * mask: the mask can hold several blobs while the outline traced from it is
 * only the largest, and a blob over a neighbouring tool would otherwise vouch
 * for an outline drawn somewhere else.
 */

import polygonClipping, { type MultiPolygon, type Ring } from 'polygon-clipping';
import { offsetClosedPolygon } from '@/shared/utils/polygonOffset';
import type { Point } from './types';
import type { SceneShape, SceneTrace } from './traceScene';
import { interiorSeed } from './toolBlobs';
import { pointInPolygon, polygonArea } from '@/shared/utils/polygon';

/** Grid samples per coverage estimate. */
const SAMPLES = 400;
/** A seeded pass must cover this share of the outline it was seeded in. */
const MIN_AGREEMENT = 0.6;
/** And be at most this many times its area. */
const MAX_GROWTH = 2.5;
/** Another outline this far inside the new one is part of the same tool. */
const SAME_TOOL = 0.5;
/** Colour outline this close to a redraw is its halo, in pixels. */
const HALO_PX = 3;
/** A piece of colour outline reaching this far past a redraw is part of the tool. */
const MIN_REACH_PX = 6;
/** Or this share of the tool's longer side, when that is more. */
const REACH_SHARE = 0.04;

/** Boolean ops run on a 1/64-pixel grid: near-coincident points make polygon-clipping throw. */
const GRID = 64;

function toRing(points: readonly Point[]): Ring {
  const ring: Ring = [];
  for (const p of points) {
    const x = Math.round(p.x * GRID) / GRID;
    const y = Math.round(p.y * GRID) / GRID;
    const last = ring.at(-1);
    if (!last || last[0] !== x || last[1] !== y) ring.push([x, y]);
  }
  return ring;
}

// polygon-clipping closes each ring by repeating its first point.
const fromRing = (ring: Ring): Point[] => ring.slice(0, -1).map(([x, y]) => ({ x, y }));

/** The unit direction an outline is longest along, from its points' spread. */
function longAxis(points: readonly Point[]): Point {
  const n = points.length;
  const mx = points.reduce((s, p) => s + p.x, 0) / n;
  const my = points.reduce((s, p) => s + p.y, 0) / n;
  let sxx = 0;
  let syy = 0;
  let sxy = 0;
  for (const p of points) {
    sxx += (p.x - mx) ** 2;
    syy += (p.y - my) ** 2;
    sxy += (p.x - mx) * (p.y - my);
  }
  const angle = 0.5 * Math.atan2(2 * sxy, sxx - syy);
  return { x: Math.cos(angle), y: Math.sin(angle) };
}

function distanceToOutline(p: Point, outline: readonly Point[]): number {
  let best = Infinity;
  for (let i = 0; i < outline.length; i++) {
    const a = outline[i];
    const b = outline[(i + 1) % outline.length];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len2 = dx * dx + dy * dy;
    const t =
      len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
    best = Math.min(best, Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy));
  }
  return best;
}

/**
 * `redraw` with each part of `colour` that reaches well past it joined back
 * on, or null when no part does.
 *
 * Seeded in the bulk of a tool, the model can draw that bulk alone: a
 * screwdriver's handle without its shaft. The shaft holds little area, so
 * such a redraw still passes the coverage test, and the tool would lose its
 * longest part. The colour pass's thin halo round the redraw stays out, so
 * the redraw keeps its edge where the two agree, and so does a shadow along
 * its side. A boolean op that fails keeps the redraw as it is.
 */
export function withLostReach(colour: readonly Point[], redraw: readonly Point[]): Point[] | null {
  if (colour.length < 3 || redraw.length < 3) return null;
  try {
    return joinLostReach(colour, redraw);
  } catch {
    return null;
  }
}

function joinLostReach(colour: readonly Point[], redraw: readonly Point[]): Point[] | null {
  const xs = colour.map((p) => p.x);
  const ys = colour.map((p) => p.y);
  const longer = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
  const reach = Math.max(MIN_REACH_PX, REACH_SHARE * longer);
  const beyond = polygonClipping.difference(
    [toRing(colour)],
    [toRing(offsetClosedPolygon(redraw, HALO_PX))]
  );
  const axis = longAxis(colour);
  const along = (p: Point): number => p.x * axis.x + p.y * axis.y;
  const ends = redraw.map(along);
  const lo = Math.min(...ends);
  const hi = Math.max(...ends);
  const parts = beyond.filter((piece) => {
    const outer = fromRing(piece[0]);
    const far = Math.max(...outer.map((p) => distanceToOutline(p, redraw)));
    // Longer past the redraw than it is wide, as a shaft or a blade is. A
    // shadow along the tool's side is wide and shallow, and the model was
    // right to leave it out.
    if (far < reach || polygonArea(outer) / far > far) return false;
    // And it makes the tool longer: a hard shadow beside a shaft, or a strip
    // of the sheet's edge, can be long and thin too, but runs alongside.
    const span = outer.map(along);
    return Math.min(...span) <= lo - reach || Math.max(...span) >= hi + reach;
  });
  if (parts.length === 0) return null;
  // Each part starts a halo away from the redraw; the colour outline next to
  // it bridges the gap.
  const bridged = parts.map((piece): MultiPolygon =>
    polygonClipping.intersection(
      [toRing(colour)],
      [toRing(offsetClosedPolygon(fromRing(piece[0]), 2 * HALO_PX))]
    )
  );
  const joined = polygonClipping.union([toRing(redraw)], ...bridged);
  // The piece that holds the redraw: a part that never touched it stays out.
  // In pixels: a 1 × 1 frame leaves the seed unnormalised.
  const seed = interiorSeed(redraw, 1, 1);
  const own = joined
    .map((piece) => fromRing(piece[0]))
    .find((outer) => pointInPolygon(seed, outer));
  return own ?? null;
}

/**
 * A seeded redraw is taken only when it covers most of the outline it was
 * seeded in, and is not much larger: a model that grabbed the whole sheet or
 * a neighbour would replace a good outline with a wrong one.
 */
export function seededAgrees(target: SceneShape, refined: SceneShape): boolean {
  return (
    coverage(
      target.imagePoints,
      refined.imagePoints,
      (refined.holes ?? []).map((h) => h.imagePoints),
      (target.holes ?? []).map((h) => h.imagePoints)
    ) >= MIN_AGREEMENT &&
    polygonArea(refined.imagePoints) <= MAX_GROWTH * polygonArea(target.imagePoints)
  );
}

export type Refinement =
  | { readonly kind: 'seeded'; readonly index: number }
  | { readonly kind: 'tapped'; readonly at: Point };

/**
 * The share of `poly`'s material that lies on `cover`'s, by grid sampling,
 * each without its holes: a tool resting in a ring's hole neither covers the
 * ring nor is covered by it.
 */
export function coverage(
  poly: readonly Point[],
  cover: readonly Point[],
  coverHoles: readonly (readonly Point[])[] = [],
  polyHoles: readonly (readonly Point[])[] = []
): number {
  const xs = poly.map((p) => p.x);
  const ys = poly.map((p) => p.y);
  const x0 = Math.min(...xs);
  const y0 = Math.min(...ys);
  const x1 = Math.max(...xs);
  const y1 = Math.max(...ys);
  // Spaced by the material's area, not the box's, so a thin ring is sampled too.
  const material = polygonArea(poly) - polyHoles.reduce((a, h) => a + polygonArea(h), 0);
  const step = Math.max(0.5, Math.sqrt(Math.max(material, 1) / SAMPLES));
  let inside = 0;
  let hit = 0;
  for (let y = y0 + step / 2; y < y1; y += step) {
    for (let x = x0 + step / 2; x < x1; x += step) {
      if (!pointInPolygon({ x, y }, poly)) continue;
      if (polyHoles.some((h) => pointInPolygon({ x, y }, h))) continue;
      inside++;
      if (pointInPolygon({ x, y }, cover) && !coverHoles.some((h) => pointInPolygon({ x, y }, h))) {
        hit++;
      }
    }
  }
  return inside === 0 ? 0 : hit / inside;
}

/**
 * `scene` with `refined` in place of the outline it redraws. A seeded pass
 * that disagrees returns `scene` itself.
 */
export function withRefinedShape(
  scene: SceneTrace,
  refined: SceneShape,
  how: Refinement
): SceneTrace {
  const outline = refined.imagePoints;
  const holes = (refined.holes ?? []).map((h) => h.imagePoints);
  if (how.kind === 'seeded') {
    if (how.index < 0 || how.index >= scene.shapes.length) return scene;
    if (!seededAgrees(scene.shapes[how.index], refined)) return scene;
  }
  // A tap in a ring's hole is not a tap on the ring.
  const tappedOn = (shape: SceneShape, at: Point): boolean =>
    pointInPolygon(at, shape.imagePoints) &&
    !(shape.holes ?? []).some((h) => pointInPolygon(at, h.imagePoints));
  const replaced = (shape: SceneShape, i: number): boolean =>
    (how.kind === 'seeded' ? i === how.index : tappedOn(shape, how.at)) ||
    coverage(
      shape.imagePoints,
      outline,
      holes,
      (shape.holes ?? []).map((h) => h.imagePoints)
    ) >= SAME_TOOL;
  const kept = scene.shapes.filter((s, i) => !replaced(s, i));
  const shapes = nestShapes([...kept, refined]).sort(
    (a, b) => polygonArea(b.imagePoints) - polygonArea(a.imagePoints)
  );
  return { ...scene, shapes };
}

const inSomeHole = (p: Point, shape: SceneShape): boolean =>
  (shape.holes ?? []).some((h) => pointInPolygon(p, h.imagePoints));

/**
 * `shapes` with each marked in a hole exactly when a point on its own
 * material lies in another shape's hole and on no other shape's material.
 * A tool in a slot of a tool that itself lies in a ring's hole sits in the
 * ring's hole too; once the slot is filled in, it sits on material. Re-decided
 * after anything joins or leaves, since a ring added round a tool, or removed
 * from round one, changes what lies where. A shape whose mark already reads
 * right comes back by reference.
 */
export function nestShapes(shapes: readonly SceneShape[]): SceneShape[] {
  return shapes.map((shape) => {
    const own = (shape.holes ?? []).map((h) => h.imagePoints);
    // In pixels: a 1 × 1 frame leaves the seed unnormalised.
    const at = interiorSeed(shape.imagePoints, 1, 1, own);
    const others = shapes.filter((other) => other !== shape);
    const held =
      others.some((other) => inSomeHole(at, other)) &&
      !others.some((other) => pointInPolygon(at, other.imagePoints) && !inSomeHole(at, other));
    if (held === (shape.inHole === true)) return shape;
    if (held) return { ...shape, inHole: true };
    const { inHole: _free, ...rest } = shape;
    return rest;
  });
}
