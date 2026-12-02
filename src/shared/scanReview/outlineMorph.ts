import type { Point, SceneShape } from '@/shared/scanTrace';

/** Points on each moving ring: enough that a tool's outline stays smooth mid-move. */
const RING_POINTS = 96;

/** One outline as it moves from one trace's tool to the other's. */
export interface MorphStep {
  readonly from: readonly Point[];
  readonly to: readonly Point[];
  /** `in`: a tool only the new trace found, which grows from its centre. `out`: one it dropped. */
  readonly fade: 'in' | 'out' | null;
}

/** An outline mid-move, in image pixels. */
export interface MorphRing {
  readonly points: readonly Point[];
  readonly opacity: number;
}

interface Box {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

function boxOf(ring: readonly Point[]): Box {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const p of ring) {
    x0 = Math.min(x0, p.x);
    y0 = Math.min(y0, p.y);
    x1 = Math.max(x1, p.x);
    y1 = Math.max(y1, p.y);
  }
  return { x0, y0, x1, y1 };
}

function overlap(a: Box, b: Box): number {
  const w = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0);
  const h = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
  if (w <= 0 || h <= 0) return 0;
  const area = (box: Box) => (box.x1 - box.x0) * (box.y1 - box.y0);
  return (w * h) / (area(a) + area(b) - w * h);
}

function centreOf(ring: readonly Point[]): Point {
  const box = boxOf(ring);
  return { x: (box.x0 + box.x1) / 2, y: (box.y0 + box.y1) / 2 };
}

/** The ring as `count` points spaced evenly along its length. */
export function resampleRing(ring: readonly Point[], count: number): Point[] {
  if (ring.length === 0) return [];
  const lengths = [0];
  for (let i = 1; i <= ring.length; i++) {
    const a = ring[i - 1];
    const b = ring[i % ring.length];
    lengths.push(lengths[i - 1] + Math.hypot(b.x - a.x, b.y - a.y));
  }
  const total = lengths[ring.length];
  if (total === 0) return Array.from({ length: count }, () => ({ ...ring[0] }));
  const out: Point[] = [];
  let seg = 0;
  for (let k = 0; k < count; k++) {
    const at = (k / count) * total;
    while (lengths[seg + 1] < at) seg++;
    const a = ring[seg];
    const b = ring[(seg + 1) % ring.length];
    const span = lengths[seg + 1] - lengths[seg];
    const t = span === 0 ? 0 : (at - lengths[seg]) / span;
    out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
  }
  return out;
}

/**
 * `to` turned to start, and run, where it best follows `from`, so a ring
 * moves into place instead of spinning or turning inside out on the way.
 */
function alignedTo(from: readonly Point[], to: readonly Point[]): Point[] {
  const n = to.length;
  let best = Infinity;
  let bestShift = 0;
  let bestReversed = false;
  // Every fourth start is close enough at this many points, and four times cheaper.
  for (const reversed of [false, true]) {
    for (let shift = 0; shift < n; shift += 4) {
      let cost = 0;
      for (let i = 0; i < n && cost < best; i += 2) {
        const j = reversed ? (shift - i + n * 2) % n : (shift + i) % n;
        cost += (from[i].x - to[j].x) ** 2 + (from[i].y - to[j].y) ** 2;
      }
      if (cost < best) {
        best = cost;
        bestShift = shift;
        bestReversed = reversed;
      }
    }
  }
  return Array.from({ length: n }, (_, i) =>
    bestReversed ? to[(bestShift - i + n * 2) % n] : to[(bestShift + i) % n]
  );
}

/**
 * The moves from one trace's tools to another's. A tool pairs with the one
 * whose box overlaps it most; a tool without a partner grows or shrinks at
 * its centre.
 */
export function planMorph(
  from: readonly SceneShape[],
  to: readonly SceneShape[]
): readonly MorphStep[] {
  const fromBoxes = from.map((s) => boxOf(s.imagePoints));
  const toBoxes = to.map((s) => boxOf(s.imagePoints));
  const pairs: { i: number; j: number; score: number }[] = [];
  fromBoxes.forEach((a, i) =>
    toBoxes.forEach((b, j) => {
      const score = overlap(a, b);
      if (score > 0) pairs.push({ i, j, score });
    })
  );
  pairs.sort((a, b) => b.score - a.score);
  const partnerOfTo = new Map<number, number>();
  const taken = new Set<number>();
  for (const { i, j } of pairs) {
    if (taken.has(i) || partnerOfTo.has(j)) continue;
    taken.add(i);
    partnerOfTo.set(j, i);
  }

  const ringOf = (shape: SceneShape) => resampleRing(shape.imagePoints, RING_POINTS);
  const dot = (shape: SceneShape) => {
    const c = centreOf(shape.imagePoints);
    return Array.from({ length: RING_POINTS }, () => c);
  };
  const steps: MorphStep[] = to.map((shape, j) => {
    const i = partnerOfTo.get(j);
    if (i === undefined) return { from: dot(shape), to: ringOf(shape), fade: 'in' };
    const start = ringOf(from[i]);
    return { from: start, to: alignedTo(start, ringOf(shape)), fade: null };
  });
  from.forEach((shape, i) => {
    if (!taken.has(i)) steps.push({ from: ringOf(shape), to: dot(shape), fade: 'out' });
  });
  return steps;
}

/** The outlines at `t`, from 0 at the old trace to 1 at the new one. */
export function morphAt(steps: readonly MorphStep[], t: number): readonly MorphRing[] {
  return steps.map(({ from, to, fade }) => ({
    points: from.map((a, i) => ({ x: a.x + (to[i].x - a.x) * t, y: a.y + (to[i].y - a.y) * t })),
    opacity: fade === 'in' ? t : fade === 'out' ? 1 - t : 1,
  }));
}
