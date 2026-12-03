/**
 * Distances between closed outlines on the board, in mm: what the pocket
 * checks and the keep-apart rule both measure with.
 */

export interface Pt {
  readonly x: number;
  readonly y: number;
}

export interface Box {
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
}

export function boxOf(rings: readonly (readonly Pt[])[]): Box {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const ring of rings) {
    for (const p of ring) {
      minX = Math.min(minX, p.x);
      minY = Math.min(minY, p.y);
      maxX = Math.max(maxX, p.x);
      maxY = Math.max(maxY, p.y);
    }
  }
  return { minX, minY, maxX, maxY };
}

export function boxGap(a: Box, b: Box): number {
  const dx = Math.max(0, a.minX - b.maxX, b.minX - a.maxX);
  const dy = Math.max(0, a.minY - b.maxY, b.minY - a.maxY);
  return Math.hypot(dx, dy);
}

export function pointToSegment(p: Pt, a: Pt, b: Pt): number {
  const ex = b.x - a.x;
  const ey = b.y - a.y;
  const len2 = ex * ex + ey * ey;
  const k = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * ex + (p.y - a.y) * ey) / len2));
  return Math.hypot(p.x - (a.x + ex * k), p.y - (a.y + ey * k));
}

function cross(o: Pt, a: Pt, b: Pt): number {
  return (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
}

/** Distance between two segments; zero when they cross or touch. */
function segmentGap(a1: Pt, a2: Pt, b1: Pt, b2: Pt): number {
  const d1 = cross(a1, a2, b1);
  const d2 = cross(a1, a2, b2);
  const d3 = cross(b1, b2, a1);
  const d4 = cross(b1, b2, a2);
  if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) {
    return 0;
  }
  return Math.min(
    pointToSegment(a1, b1, b2),
    pointToSegment(a2, b1, b2),
    pointToSegment(b1, a1, a2),
    pointToSegment(b2, a1, a2)
  );
}

function segmentBox(a: Pt, b: Pt): Box {
  return {
    minX: Math.min(a.x, b.x),
    minY: Math.min(a.y, b.y),
    maxX: Math.max(a.x, b.x),
    maxY: Math.max(a.y, b.y),
  };
}

/**
 * The least distance between two sets of closed rings, looking only at edges
 * within `reach` of the other set: zero when any edges cross or touch, and
 * Infinity when nothing is that close.
 */
export function ringsGap(
  a: readonly (readonly Pt[])[],
  aBox: Box,
  b: readonly (readonly Pt[])[],
  bBox: Box,
  reach: number
): number {
  const near = (rings: readonly (readonly Pt[])[], other: Box) => {
    const out: (readonly [Pt, Pt, Box])[] = [];
    for (const ring of rings) {
      for (let i = 0; i < ring.length; i++) {
        const p = ring[i];
        const q = ring[(i + 1) % ring.length];
        const box = segmentBox(p, q);
        if (boxGap(box, other) <= reach) out.push([p, q, box]);
      }
    }
    return out;
  };
  const sa = near(a, bBox);
  const sb = near(b, aBox);
  let best = Infinity;
  for (const [a1, a2, ab] of sa) {
    for (const [b1, b2, bb] of sb) {
      if (boxGap(ab, bb) >= best) continue;
      best = Math.min(best, segmentGap(a1, a2, b1, b2));
      if (best === 0) return 0;
    }
  }
  return best;
}

export function pointInRing(ring: readonly Pt[], p: Pt): boolean {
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

/** Whether one set of rings lies inside the other, given that no edges cross. */
export function nested(a: readonly (readonly Pt[])[], b: readonly (readonly Pt[])[]): boolean {
  const first = (rings: readonly (readonly Pt[])[]) => rings.find((r) => r.length > 0)?.[0];
  const pa = first(a);
  const pb = first(b);
  return (
    (pa !== undefined && b.some((ring) => pointInRing(ring, pa))) ||
    (pb !== undefined && a.some((ring) => pointInRing(ring, pb)))
  );
}

/** Inside the rings by the even-odd rule, so an island's ring cuts a hole. */
export function insideRings(rings: readonly (readonly Pt[])[], p: Pt): boolean {
  return rings.filter((ring) => pointInRing(ring, p)).length % 2 === 1;
}

// The distance to an edge changes by at most the distance moved, so sampling
// every quarter millimetre reads the deepest point to within an eighth.
const SAMPLES_PER_MM = 4;
// A stored cutout has no size or point limit here, so a crafted outline could
// ask for millions of samples. One call shares this budget across its edges,
// which holds the quarter-millimetre spacing up to 2 m of crossing edge.
const MAX_SAMPLES = 8192;

/** The part of segment p to q inside the box, as [from, to] along it, or null. */
function clipToBox(p: Pt, q: Pt, box: Box): readonly [number, number] | null {
  const dx = q.x - p.x;
  const dy = q.y - p.y;
  let from = 0;
  let to = 1;
  for (const [den, num] of [
    [-dx, p.x - box.minX],
    [dx, box.maxX - p.x],
    [-dy, p.y - box.minY],
    [dy, box.maxY - p.y],
  ]) {
    if (den === 0) {
      if (num < 0) return null;
      continue;
    }
    const t = num / den;
    if (den < 0) from = Math.max(from, t);
    else to = Math.min(to, t);
    if (from > to) return null;
  }
  return [from, to];
}

/**
 * How far the rings `a` reach inside the rings `b`: the deepest point of an
 * edge of `a`, sampled where it crosses the box of `b`,
 * measured to the nearest edge of `b`. Zero when no point of `a` lies inside `b`.
 */
export function reachInto(a: readonly (readonly Pt[])[], b: readonly (readonly Pt[])[]): number {
  const toEdge = (p: Pt): number => {
    let least = Infinity;
    for (const ring of b) {
      for (let i = 0; i < ring.length; i++) {
        least = Math.min(least, pointToSegment(p, ring[i], ring[(i + 1) % ring.length]));
      }
    }
    return least;
  };
  const box = boxOf(b);
  const spans: { p: Pt; q: Pt; from: number; to: number; length: number }[] = [];
  for (const ring of a) {
    for (let i = 0; i < ring.length; i++) {
      const p = ring[i];
      const q = ring[(i + 1) % ring.length];
      const span = clipToBox(p, q, box);
      if (!span) continue;
      const [from, to] = span;
      spans.push({ p, q, from, to, length: Math.hypot(q.x - p.x, q.y - p.y) * (to - from) });
    }
  }
  const total = spans.reduce((sum, span) => sum + span.length, 0);
  const spacing = Math.max(1 / SAMPLES_PER_MM, total / MAX_SAMPLES);
  let deepest = 0;
  for (const { p, q, from, to, length } of spans) {
    const steps = Math.max(1, Math.ceil(length / spacing));
    for (let k = 0; k < steps; k++) {
      const t = from + ((to - from) * k) / steps;
      const at = { x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t };
      if (insideRings(b, at)) deepest = Math.max(deepest, toEdge(at));
    }
  }
  return deepest;
}
