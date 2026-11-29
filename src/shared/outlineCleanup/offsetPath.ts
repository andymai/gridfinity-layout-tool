/**
 * A closed path of lines and cubics moved out by a distance along its normals.
 *
 * Each point moves to where the offsets of its two sides meet, so a straight
 * edge moves parallel to itself and a squared edge stays square. A curve's
 * handles keep their directions and scale with the radius the curve has where
 * it leaves the point, as an arc's do when it is offset. That follows the
 * true offset closely for a distance small beside the radius; a caller that
 * needs an exact bound measures the result.
 */

import type { PathPoint } from '@/shared/types/bin';
import { flattenPath } from '@/shared/utils/pathGeometryBezier';
import type { Pt } from './runs';

/**
 * Furthest a sharp point may move, as a multiple of the distance: a spike's
 * full miter would carry its tip far past anything the push needs to hold.
 */
const MITER_LIMIT = 2;
/** Below this length, in mm, a direction is taken as no direction. */
const TINY = 1e-9;
/** Most a handle may lengthen or shorten in one offset. */
const MAX_STRETCH = 3;

const sub = (a: Pt, b: Pt): Pt => ({ x: a.x - b.x, y: a.y - b.y });
const add = (a: Pt, b: Pt): Pt => ({ x: a.x + b.x, y: a.y + b.y });
const scale = (a: Pt, k: number): Pt => ({ x: a.x * k, y: a.y * k });

function unit(v: Pt): Pt | null {
  const l = Math.hypot(v.x, v.y);
  return l > TINY ? { x: v.x / l, y: v.y / l } : null;
}

const handle = (h: PathPoint['handleIn']): Pt | null => (h ? { x: h.dx, y: h.dy } : null);

/** The control point a segment leaves `p` toward, or `p` for a straight start. */
const outControl = (p: PathPoint): Pt => add(p, handle(p.handleOut) ?? { x: 0, y: 0 });
const inControl = (p: PathPoint): Pt => add(p, handle(p.handleIn) ?? { x: 0, y: 0 });

/** Direction of travel arriving at `path[i]` and leaving it. */
function tangents(path: readonly PathPoint[], i: number): { into: Pt | null; from: Pt | null } {
  const n = path.length;
  const p = path[i];
  const before = path[(i - 1 + n) % n];
  const after = path[(i + 1) % n];
  const into =
    unit(sub(p, inControl(p))) ?? unit(sub(p, outControl(before))) ?? unit(sub(p, before));
  const from = unit(sub(outControl(p), p)) ?? unit(sub(inControl(after), p)) ?? unit(sub(after, p));
  return { into, from };
}

/** Signed area of the path as drawn: a ring of two curved anchors has none between its anchors. */
function signedArea(path: readonly PathPoint[]): number {
  const ring = flattenPath(path);
  let area = 0;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    area += a.x * b.y - b.x * a.y;
  }
  return area / 2;
}

/**
 * Curvature, in 1/mm, where a cubic leaves `p0` for `c1` and then `c2`:
 * positive where it turns left. Null for a zero-length handle.
 */
function curvature(p0: Pt, c1: Pt, c2: Pt): number | null {
  const a = sub(c1, p0);
  const b = add(sub(c2, scale(c1, 2)), p0);
  const length = Math.hypot(a.x, a.y);
  if (length < TINY) return null;
  return ((2 / 3) * (a.x * b.y - a.y * b.x)) / length ** 3;
}

/**
 * `path` moved `d` mm out of the area it encloses, or into it for a negative
 * `d`. The anchors and handles keep their order; a segment the move turns
 * around is taken out, its two anchors made one.
 */
export function offsetPath(path: readonly PathPoint[], d: number): PathPoint[] {
  const n = path.length;
  if (n < 2 || d === 0) return path.map((p) => ({ ...p }));
  // The right-hand normal of a positively wound path points out of it.
  const side = signedArea(path) >= 0 ? 1 : -1;
  const normal = (dir: Pt): Pt => ({ x: side * dir.y, y: -side * dir.x });

  const moved = path.map((p, i) => {
    const { into, from } = tangents(path, i);
    const a = into ? normal(into) : null;
    const b = from ? normal(from) : null;
    const na = a ?? b;
    const nb = b ?? a;
    if (!na || !nb) return { x: p.x, y: p.y };
    const sum = add(na, nb);
    const dot = na.x * nb.x + na.y * nb.y;
    // The point on both offset lines: m·na = m·nb = d.
    let m = dot > -1 + 1e-9 ? scale(sum, d / (1 + dot)) : scale(nb, d);
    const reach = Math.hypot(m.x, m.y);
    if (reach > MITER_LIMIT * Math.abs(d)) m = scale(m, (MITER_LIMIT * Math.abs(d)) / reach);
    return add(p, m);
  });

  // An arc of radius r offset by d is the same arc at radius r + d, so its
  // handles scale by 1 + d/r, the curvature taken positive where the path
  // bends toward the area it encloses. Its chord scales by as much, so the
  // scale stays between 1 and the chord's own: a short curve between two
  // corners, whose chord the corners hold, keeps its handles and cannot grow
  // a loop.
  const stretch = (h: Pt, bend: number | null, chord: number): Pt => {
    if (bend === null) return h;
    const k = 1 + side * d * bend;
    const bounded = Math.min(Math.max(1, chord), Math.max(Math.min(1, chord), k));
    return scale(h, Math.min(MAX_STRETCH, Math.max(1 / MAX_STRETCH, bounded)));
  };
  const handleOut: (Pt | null)[] = path.map((p) => handle(p.handleOut));
  const handleIn: (Pt | null)[] = path.map((p) => handle(p.handleIn));
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const out = handleOut[i];
    const inn = handleIn[j];
    if (!out && !inn) continue;
    const c1 = outControl(path[i]);
    const c2 = inControl(path[j]);
    const before = Math.hypot(path[j].x - path[i].x, path[j].y - path[i].y);
    const after = Math.hypot(moved[j].x - moved[i].x, moved[j].y - moved[i].y);
    const chord = before > TINY ? after / before : 1;
    if (out) handleOut[i] = stretch(out, curvature(path[i], c1, c2), chord);
    // Read backwards from its end, the segment turns the other way.
    const back = curvature(path[j], c2, c1);
    if (inn) handleIn[j] = stretch(inn, back === null ? null : -back, chord);
  }

  const asHandle = (h: Pt | null) => (h ? { dx: h.x, dy: h.y } : null);
  const result = path.map((p, i) => ({
    ...p,
    x: moved[i].x,
    y: moved[i].y,
    handleIn: asHandle(handleIn[i]),
    handleOut: asHandle(handleOut[i]),
  }));
  const chords = path.map((p, i) => sub(path[(i + 1) % n], p));
  return withoutFolds(result, chords, Math.abs(d));
}

/** Where the line through `p` along `u` meets the line through `q` along `v`. */
function meet(p: Pt, u: Pt, q: Pt, v: Pt): Pt | null {
  const cross = u.x * v.y - u.y * v.x;
  if (Math.abs(cross) < 1e-9) return null;
  const w = sub(q, p);
  return add(p, scale(u, (w.x * v.y - w.y * v.x) / cross));
}

/**
 * `path` with every segment that runs against its chord before the move, in
 * `chords`, taken out: a segment shorter than the move turns around, and the
 * outline folds back over itself there. Its two anchors become one, where the
 * line into the first meets the line out of the second.
 */
function withoutFolds(path: PathPoint[], chords: Pt[], d: number): PathPoint[] {
  let current = path;
  let before = chords;
  while (current.length > 2) {
    const n = current.length;
    const k = current.findIndex((p, i) => {
      const chord = sub(current[(i + 1) % n], p);
      return chord.x * before[i].x + chord.y * before[i].y < 0;
    });
    if (k < 0) break;
    const j = (k + 1) % n;
    const a = current[k];
    const b = current[j];
    const into = tangents(current, k).into;
    const from = tangents(current, j).from;
    const middle = scale(add(a, b), 0.5);
    const corner = into && from ? meet(a, into, b, from) : null;
    // A corner far off means the two lines are nearly parallel: meet halfway.
    const reach = Math.hypot(b.x - a.x, b.y - a.y) + MITER_LIMIT * d;
    const at =
      corner && Math.hypot(corner.x - middle.x, corner.y - middle.y) <= reach ? corner : middle;
    const merged: PathPoint = { ...a, x: at.x, y: at.y, handleOut: b.handleOut };
    current =
      j === 0
        ? [merged, ...current.slice(1, k)]
        : [...current.slice(0, k), merged, ...current.slice(j + 1)];
    before = j === 0 ? before.slice(0, k) : [...before.slice(0, k), ...before.slice(j)];
  }
  return current;
}
