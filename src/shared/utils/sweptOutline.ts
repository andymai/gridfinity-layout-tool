export interface OutlinePoint {
  readonly x: number;
  readonly y: number;
}

/**
 * One piece of a closed outline: a straight edge, or with `via` a circular arc
 * through it. An arc must not turn through vertical, so split it there.
 */
export interface OutlinePiece {
  readonly from: OutlinePoint;
  readonly to: OutlinePoint;
  readonly via?: OutlinePoint;
}

/** A stretch of an outline that faces one way along Y. */
export interface SweepRun<P extends OutlinePiece> {
  /** True when the run faces the way the sweep goes, so the sweep carries it. */
  readonly moves: boolean;
  readonly pieces: readonly P[];
}

/** An edge that runs this little across X runs straight along Y (mm). */
const ALONG_Y_MM = 1e-9;

/** Points this close count as touching when a swept outline is checked (mm). */
const TOUCH_MM = 1e-6;

/** +1 when a piece of a counter-clockwise outline faces +Y, -1 for -Y, 0 along Y. */
function facing(piece: OutlinePiece): -1 | 0 | 1 {
  const dx = piece.to.x - piece.from.x;
  if (piece.via === undefined && Math.abs(dx) <= ALONG_Y_MM) return 0;
  return dx < 0 ? 1 : -1;
}

/**
 * Splits a closed counter-clockwise outline into the runs that a sweep along
 * `toward` Y carries whole or leaves in place. Each run starts and ends on a
 * piece that crosses X. A piece along Y inside a run goes with it. One between
 * two runs is left out: the sweep stretches it into the side that joins them,
 * from where one run ends to where the next starts.
 */
export function sweepRuns<P extends OutlinePiece>(
  pieces: readonly P[],
  toward: 1 | -1
): SweepRun<P>[] | null {
  const sides = pieces.map(facing);
  let previous = 0;
  for (let i = sides.length - 1; i >= 0 && previous === 0; i--) previous = sides[i];
  let start = -1;
  for (let i = 0; i < sides.length && start < 0; i++) {
    if (sides[i] !== 0 && sides[i] !== previous) start = i;
    else if (sides[i] !== 0) previous = sides[i];
  }
  if (start < 0) return null;

  const runs: SweepRun<P>[] = [];
  let side = sides[start];
  let run: P[] = [];
  let along: P[] = [];
  for (let k = 0; k < pieces.length; k++) {
    const i = (start + k) % pieces.length;
    if (sides[i] === 0) {
      along.push(pieces[i]);
      continue;
    }
    if (sides[i] === side) {
      run.push(...along);
    } else {
      runs.push({ moves: side === toward, pieces: run });
      side = sides[i];
      run = [];
    }
    along = [];
    run.push(pieces[i]);
  }
  runs.push({ moves: side === toward, pieces: run });
  return runs;
}

function signedArea(ring: readonly OutlinePoint[]): number {
  let area = 0;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    area += a.x * b.y - b.x * a.y;
  }
  return area / 2;
}

function withoutRepeats(ring: readonly OutlinePoint[]): OutlinePoint[] {
  const out = ring.filter((p, i) => {
    const q = ring[(i + 1) % ring.length];
    return Math.abs(p.x - q.x) > TOUCH_MM || Math.abs(p.y - q.y) > TOUCH_MM;
  });
  return out;
}

/** The ring counter-clockwise, without repeated points or a closing copy of the first. */
export function counterClockwise(ring: readonly OutlinePoint[]): OutlinePoint[] {
  const clean = withoutRepeats(ring);
  return signedArea(clean) < 0 ? clean.reverse() : clean;
}

const edgesOf = (ring: readonly OutlinePoint[]): OutlinePiece[] =>
  ring.map((from, i) => ({ from, to: ring[(i + 1) % ring.length] }));

function nearSegment(p: OutlinePoint, a: OutlinePoint, b: OutlinePoint): boolean {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length2 = dx * dx + dy * dy;
  const t =
    length2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / length2));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy)) <= TOUCH_MM;
}

const turn = (o: OutlinePoint, a: OutlinePoint, b: OutlinePoint): number =>
  (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);

function segmentsMeet(a: OutlinePoint, b: OutlinePoint, c: OutlinePoint, d: OutlinePoint): boolean {
  const d1 = turn(c, d, a);
  const d2 = turn(c, d, b);
  const d3 = turn(a, b, c);
  const d4 = turn(a, b, d);
  if (d1 * d2 < 0 && d3 * d4 < 0) return true;
  return (
    nearSegment(a, c, d) || nearSegment(b, c, d) || nearSegment(c, a, b) || nearSegment(d, a, b)
  );
}

/** True when two edges of the ring that do not share a corner cross or touch. */
export function crossesItself(ring: readonly OutlinePoint[]): boolean {
  const n = ring.length;
  const edges = ring.map((a, i) => {
    const b = ring[(i + 1) % n];
    return { i, a, b, lo: Math.min(a.x, b.x), hi: Math.max(a.x, b.x) };
  });
  edges.sort((p, q) => p.lo - q.lo);
  for (let s = 0; s < n; s++) {
    const e = edges[s];
    for (let t = s + 1; t < n && edges[t].lo <= e.hi + TOUCH_MM; t++) {
      const f = edges[t];
      const gap = Math.abs(e.i - f.i);
      if (gap === 1 || gap === n - 1) continue;
      if (segmentsMeet(e.a, e.b, f.a, f.b)) return true;
    }
  }
  return false;
}

/**
 * A closed outline swept `sweep` mm along Y: what faces the sweep moves, the
 * rest stays, and sides along Y join the two. Null when the swept outline
 * crosses or touches itself, which happens where the sweep is longer than a gap
 * the outline leaves across Y. That region is not one outline swept.
 */
export function sweptOutline(
  points: readonly OutlinePoint[],
  sweep: number
): OutlinePoint[] | null {
  const ring = counterClockwise(points);
  if (sweep === 0) return ring;
  const runs = sweepRuns(edgesOf(ring), sweep > 0 ? 1 : -1);
  if (!runs) return null;
  const out: OutlinePoint[] = [];
  for (const run of runs) {
    const dy = run.moves ? sweep : 0;
    out.push({ x: run.pieces[0].from.x, y: run.pieces[0].from.y + dy });
    for (const piece of run.pieces) out.push({ x: piece.to.x, y: piece.to.y + dy });
  }
  const swept = withoutRepeats(out);
  return crossesItself(swept) ? null : swept;
}

/**
 * A slice's runs in the order that pairs each with the nearest run of `to`, or
 * null when they do not pair. Where the split starts depends on the slice, so
 * the cycle is turned to match. A run may hold more pieces on one slice than on
 * the other, as a sharp wall does under a rounded rim.
 */
export function pairedRuns<P extends OutlinePiece>(
  runs: readonly SweepRun<P>[],
  to: readonly SweepRun<OutlinePiece>[]
): SweepRun<P>[] | null {
  if (runs.length !== to.length) return null;
  let best: SweepRun<P>[] | null = null;
  let bestGap = Infinity;
  for (let k = 0; k < runs.length; k++) {
    const turned = runs.map((_, r) => runs[(r + k) % runs.length]);
    if (turned.some((run, r) => run.moves !== to[r].moves)) continue;
    const gap = turned.reduce((sum, run, r) => {
      const a = run.pieces[0].from;
      const b = to[r].pieces[0].from;
      return sum + Math.hypot(a.x - b.x, a.y - b.y);
    }, 0);
    if (gap < bestGap) {
      best = turned;
      bestGap = gap;
    }
  }
  return best;
}

/**
 * Whether a wall and the rim it flares to split into runs that pair up for a
 * sweep along `toward` Y, so every outline lofted between them can be swept.
 */
export function runsPair(
  wall: readonly OutlinePoint[],
  rim: readonly OutlinePoint[],
  toward: 1 | -1
): boolean {
  const a = sweepRuns(edgesOf(counterClockwise(wall)), toward);
  const b = sweepRuns(edgesOf(counterClockwise(rim)), toward);
  return a !== null && b !== null && pairedRuns(b, a) !== null;
}
