/**
 * How far a cleaned pocket falls inside the pocket it was cleaned from: the
 * most that any part of the original lies outside the cleaned one, or any
 * part of the cleaned outline reaches into the original. Zero when the
 * cleaned pocket holds the whole original.
 */

import type { PathPoint } from '@/shared/types/bin';
import { flattenPathToPolyline } from '@/shared/utils/pathCutoutOutline';
import type { Region } from './mirror';
import type { Pt } from './runs';

export interface CleanedRings {
  readonly path: readonly PathPoint[];
  readonly holes: readonly (readonly PathPoint[])[];
}

/**
 * What the measures of one pocket may spend: a cell searched or an edge read
 * counts one. Time follows this count, whatever makes the rings slow.
 */
export interface GaugeWork {
  spent: number;
  readonly most: number;
}

/** A measure spent past `GaugeWork.most`. */
export class GaugeOverworked extends Error {}

/** Spacing, in mm, of the points measured along every ring. */
const SAMPLE_MM = 0.02;
/**
 * Chord tolerance, in mm, for the cleaned outline's curves as drawn: where a
 * curve bows into the pocket its chords pass outside it, so this is how far
 * the measure of the chords can miss the curve.
 */
const DRAWN_TOLERANCE_MM = 0.00002;
/** Most halvings of one curve when it is flattened: a 2^-18 share of it is flat. */
const MAX_SPLITS = 18;
/** A corner this close to an edge counts as on it. */
const ON_EDGE_MM = 1e-9;
/** Rings this close count as touching: a corner snapped onto another ring, then turned. */
const TOUCH_MM = 1e-6;
/** How far beside an edge the exact test looks, in mm: past `ON_EDGE_MM`, short of any feature. */
const PROBE_MM = 1e-6;

function signedArea(ring: readonly Pt[]): number {
  let area = 0;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    area += a.x * b.y - b.x * a.y;
  }
  return area / 2;
}

/** `ring` with coincident neighbours dropped, wound so that the pocket lies on its left. */
function pocketOnLeft(ring: readonly Pt[], isHole: boolean): Pt[] {
  const out: Pt[] = [];
  for (const p of ring) {
    const last = out.at(-1);
    if (!last || last.x !== p.x || last.y !== p.y) out.push(p);
  }
  while (out.length > 1 && out[0].x === out.at(-1)?.x && out[0].y === out.at(-1)?.y) out.pop();
  const positive = signedArea(out) > 0;
  return positive === !isHole ? out : out.reverse();
}

/** Points along `ring` no further apart than `SAMPLE_MM`, its corners among them. */
function samples(ring: readonly Pt[]): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    const steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / SAMPLE_MM));
    for (let k = 0; k < steps; k++) {
      out.push({ x: a.x + ((b.x - a.x) * k) / steps, y: a.y + ((b.y - a.y) * k) / steps });
    }
  }
  return out;
}

const STRIDE = 1 << 20;
/** How far past a piece of an edge its cells reach, so that rounding drops no cell it touches. */
const CELL_EDGE_MM = 1e-9;

/**
 * Where the edges of one row of cells cross the line through the row's middle,
 * left to right, with what lies right of each crossing: how many rings it
 * crosses an odd number of times, and whether the outline is one of them.
 */
interface RowCrossings {
  readonly xs: Float64Array;
  readonly oddRings: Int32Array;
  readonly outlineOdd: Uint8Array;
}
/** Rings of cells searched before a point with no edge in reach is tested for being inside. */
const DEEP_RINGS = 4;

/**
 * A pocket's rings on a grid, for the signed distance from any point to the
 * pocket's edge: positive outside the pocket, negative inside.
 */
class PocketIndex {
  private readonly xs: Float64Array;
  private readonly ys: Float64Array;
  /** Each vertex's next and previous vertex on its own ring. */
  private readonly next: Int32Array;
  private readonly prev: Int32Array;
  /** The pocket turns left at the vertex: inside it is inside both edges there. */
  private readonly convex: Uint8Array;
  /** Each vertex's ring, as its place in the rings given: 0 is the outline, the rest islands. */
  private readonly ringOf: Int32Array;
  private readonly cells = new Map<number, number[]>();
  /** Each row's edges, then its crossings, built on the first inside test that needs them. */
  private rowEdges: Map<number, Set<number>> | null = null;
  private readonly rows = new Map<number, RowCrossings>();
  private readonly size: number;
  private readonly minX: number;
  private readonly minY: number;
  private readonly spanX: number;
  private readonly spanY: number;
  private readonly work: GaugeWork | undefined;

  constructor(rings: readonly (readonly Pt[])[], work?: GaugeWork) {
    this.work = work;
    const wound = rings
      .map((ring, i) => ({ ring: pocketOnLeft(ring, i > 0), index: i }))
      .filter(({ ring }) => ring.length >= 3);
    const n = wound.reduce((sum, { ring }) => sum + ring.length, 0);
    this.xs = new Float64Array(n);
    this.ys = new Float64Array(n);
    this.next = new Int32Array(n);
    this.prev = new Int32Array(n);
    this.convex = new Uint8Array(n);
    this.ringOf = new Int32Array(n);
    let base = 0;
    let perimeter = 0;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const { ring, index } of wound) {
      const m = ring.length;
      ring.forEach((p, k) => {
        const i = base + k;
        this.xs[i] = p.x;
        this.ys[i] = p.y;
        this.next[i] = base + ((k + 1) % m);
        this.prev[i] = base + ((k - 1 + m) % m);
        const a = ring[(k - 1 + m) % m];
        const b = ring[(k + 1) % m];
        this.ringOf[i] = index;
        this.convex[i] = (p.x - a.x) * (b.y - p.y) - (p.y - a.y) * (b.x - p.x) > 0 ? 1 : 0;
        perimeter += Math.hypot(b.x - p.x, b.y - p.y);
        minX = Math.min(minX, p.x);
        minY = Math.min(minY, p.y);
        maxX = Math.max(maxX, p.x);
        maxY = Math.max(maxY, p.y);
      });
      base += m;
    }
    this.minX = minX;
    this.minY = minY;
    this.size = Math.max(0.05, (4 * perimeter) / Math.max(1, n));
    this.spanX = Math.ceil((maxX - minX) / this.size) + 1;
    this.spanY = Math.ceil((maxY - minY) / this.size) + 1;
    for (let e = 0; e < n; e++) {
      const f = this.next[e];
      this.alongEdge(this.xs[e], this.ys[e], this.xs[f], this.ys[f], (key) => {
        const list = this.cells.get(key);
        if (list === undefined) this.cells.set(key, [e]);
        else if (list.at(-1) !== e) list.push(e);
      });
    }
  }

  /**
   * Each cell that the segment from (ax, ay) to (bx, by) passes through, by
   * key, and its near neighbours where it runs along a cell's side: pieces no
   * longer than a cell, each with its box. A box of the whole segment would
   * hold a slanted edge's square of cells.
   */
  private alongEdge(ax: number, ay: number, bx: number, by: number, visit: (key: number) => void) {
    const pieces = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / this.size));
    for (let k = 0; k < pieces; k++) {
      const [px, py] = [ax + ((bx - ax) * k) / pieces, ay + ((by - ay) * k) / pieces];
      const [qx, qy] = [ax + ((bx - ax) * (k + 1)) / pieces, ay + ((by - ay) * (k + 1)) / pieces];
      const x0 = this.cell(Math.min(px, qx) - CELL_EDGE_MM, this.minX);
      const x1 = this.cell(Math.max(px, qx) + CELL_EDGE_MM, this.minX);
      const y0 = this.cell(Math.min(py, qy) - CELL_EDGE_MM, this.minY);
      const y1 = this.cell(Math.max(py, qy) + CELL_EDGE_MM, this.minY);
      for (let ix = x0; ix <= x1; ix++) {
        for (let iy = y0; iy <= y1; iy++) visit(ix * STRIDE + iy);
      }
    }
  }

  private cell(v: number, origin: number): number {
    return Math.floor((v - origin) / this.size);
  }

  /** Charges the read of one cell to the work: the cell, and each edge in it. */
  private charge(work: GaugeWork, list: readonly number[] | undefined): void {
    work.spent += 1 + (list?.length ?? 0);
    if (work.spent > work.most) throw new GaugeOverworked();
  }

  // The count lives in `charge`, so that this stays small enough for the engine to inline.
  private read(key: number): readonly number[] | undefined {
    const list = this.cells.get(key);
    if (this.work !== undefined) this.charge(this.work, list);
    return list;
  }

  /** Squared distance from `p` to edge `e`, and where along it the nearest point lies. */
  private toEdge(px: number, py: number, e: number): { d2: number; t: number } {
    const f = this.next[e];
    const ax = this.xs[e];
    const ay = this.ys[e];
    const dx = this.xs[f] - ax;
    const dy = this.ys[f] - ay;
    const l2 = dx * dx + dy * dy;
    const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2));
    const qx = ax + dx * t - px;
    const qy = ay + dy * t - py;
    return { d2: qx * qx + qy * qy, t };
  }

  /** Whether `p` lies left of edge `e`, the pocket's side. */
  private leftOf(px: number, py: number, e: number): boolean {
    const f = this.next[e];
    const cross =
      (this.xs[f] - this.xs[e]) * (py - this.ys[e]) - (this.ys[f] - this.ys[e]) * (px - this.xs[e]);
    return cross > 0;
  }

  /** Every corner of every ring. */
  corners(): Pt[] {
    return Array.from(this.xs, (x, i) => ({ x, y: this.ys[i] }));
  }

  /** Every edge of every ring, as its two ends. */
  edges(): [Pt, Pt][] {
    return Array.from(this.xs, (x, e): [Pt, Pt] => [
      { x, y: this.ys[e] },
      { x: this.xs[this.next[e]], y: this.ys[this.next[e]] },
    ]);
  }

  /**
   * The middle of every edge, moved `by` mm square to it: into the pocket for
   * a positive `by`, out of it for a negative one.
   */
  probes(by: number): Pt[] {
    return Array.from(this.xs, (x, e) => {
      const f = this.next[e];
      const dx = this.xs[f] - x;
      const dy = this.ys[f] - this.ys[e];
      const length = Math.hypot(dx, dy);
      // The pocket lies on each edge's left.
      return {
        x: (x + this.xs[f]) / 2 - (by * dy) / length,
        y: (this.ys[e] + this.ys[f]) / 2 + (by * dx) / length,
      };
    });
  }

  /** Whether the segment from `a` to `b` crosses an edge, through both, not at an end. */
  crosses(a: Pt, b: Pt): boolean {
    const side = (o: Pt, p: Pt, q: Pt) => (p.x - o.x) * (q.y - o.y) - (p.y - o.y) * (q.x - o.x);
    // Two edges cross only in a cell that both pass through.
    let found = false;
    this.alongEdge(a.x, a.y, b.x, b.y, (key) => {
      if (found) return;
      for (const e of this.read(key) ?? []) {
        const c = { x: this.xs[e], y: this.ys[e] };
        const d = { x: this.xs[this.next[e]], y: this.ys[this.next[e]] };
        if (side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0) {
          found = true;
          return;
        }
      }
    });
    return found;
  }

  /** Whether the boxes of edges `e` and `g`, grown by `TOUCH_MM`, meet: if not, neither do they. */
  private boxesMeet(e: number, g: number): boolean {
    const [f, h] = [this.next[e], this.next[g]];
    return (
      Math.min(this.xs[e], this.xs[f]) - TOUCH_MM <= Math.max(this.xs[g], this.xs[h]) &&
      Math.min(this.xs[g], this.xs[h]) - TOUCH_MM <= Math.max(this.xs[e], this.xs[f]) &&
      Math.min(this.ys[e], this.ys[f]) - TOUCH_MM <= Math.max(this.ys[g], this.ys[h]) &&
      Math.min(this.ys[g], this.ys[h]) - TOUCH_MM <= Math.max(this.ys[e], this.ys[f])
    );
  }

  /** The least distance between edges `e` and `g`: 0 where they cross. */
  private gap(e: number, g: number): number {
    const [a, b] = [this.point(e), this.point(this.next[e])];
    const [c, d] = [this.point(g), this.point(this.next[g])];
    const side = (o: Pt, p: Pt, q: Pt) => (p.x - o.x) * (q.y - o.y) - (p.y - o.y) * (q.x - o.x);
    if (side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0) return 0;
    const toSegment = (p: Pt, s: Pt, t: Pt) => {
      const [dx, dy] = [t.x - s.x, t.y - s.y];
      const l2 = dx * dx + dy * dy;
      const u = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - s.x) * dx + (p.y - s.y) * dy) / l2));
      return Math.hypot(s.x + dx * u - p.x, s.y + dy * u - p.y);
    };
    return Math.min(toSegment(a, c, d), toSegment(b, c, d), toSegment(c, a, b), toSegment(d, a, b));
  }

  private point(i: number): Pt {
    return { x: this.xs[i], y: this.ys[i] };
  }

  /**
   * Whether no two rings cross or touch, and each island lies inside the
   * outline and outside the other islands, judged by one corner of each.
   */
  ringsApart(): boolean {
    // A touch, at a corner, a T or along a side, counts as much as a crossing:
    // with none, one corner of each island tells which side of each ring it is on.
    for (let e = 0; e < this.xs.length; e++) {
      const found = { touch: false };
      const f = this.next[e];
      this.alongEdge(this.xs[e], this.ys[e], this.xs[f], this.ys[f], (key) => {
        found.touch ||= (this.read(key) ?? []).some(
          (g) =>
            this.ringOf[g] !== this.ringOf[e] && this.boxesMeet(e, g) && this.gap(e, g) <= TOUCH_MM
        );
      });
      if (found.touch) return false;
    }
    const firsts = new Map<number, number>();
    this.ringOf.forEach((ring, i) => {
      if (!firsts.has(ring)) firsts.set(ring, i);
    });
    for (const [ring, i] of firsts) {
      if (ring === 0) continue;
      const p = { x: this.xs[i], y: this.ys[i] };
      const odd = this.oddRingsAt(p, this.cell(p.x, this.minX), this.cell(p.y, this.minY), ring);
      if (!odd.has(0) || odd.size !== 1) return false;
    }
    return true;
  }

  private row(cy: number): RowCrossings {
    const known = this.rows.get(cy);
    if (known) return known;
    if (!this.rowEdges) {
      this.rowEdges = new Map();
      for (const [key, edges] of this.cells) {
        const iy = key % STRIDE;
        const set = this.rowEdges.get(iy) ?? new Set<number>();
        for (const e of edges) set.add(e);
        this.rowEdges.set(iy, set);
      }
    }
    const y = this.minY + (cy + 0.5) * this.size;
    const hits: { x: number; ring: number }[] = [];
    for (const e of this.rowEdges.get(cy) ?? []) {
      const f = this.next[e];
      const ay = this.ys[e];
      const by = this.ys[f];
      if (ay > y === by > y) continue;
      const x = this.xs[e] + ((y - ay) * (this.xs[f] - this.xs[e])) / (by - ay);
      hits.push({ x, ring: this.ringOf[e] });
    }
    hits.sort((a, b) => a.x - b.x);
    const n = hits.length;
    const table: RowCrossings = {
      xs: new Float64Array(hits.map((hit) => hit.x)),
      oddRings: new Int32Array(n + 1),
      outlineOdd: new Uint8Array(n + 1),
    };
    const odd = new Set<number>();
    for (let i = n - 1; i >= 0; i--) {
      const ring = hits[i].ring;
      if (odd.has(ring)) odd.delete(ring);
      else odd.add(ring);
      table.oddRings[i] = odd.size;
      table.outlineOdd[i] = odd.has(0) ? 1 : 0;
    }
    this.rows.set(cy, table);
    return table;
  }

  /**
   * Whether `p` lies inside the pocket: inside the outline and in no island,
   * each ring counted on its own by the edges of it that cross a ray from `p`.
   * Islands that overlap, nest or stray past the outline cut as their union,
   * as the builder cuts them.
   */
  private contains(p: Pt): boolean {
    const cx = this.cell(p.x, this.minX);
    const cy = this.cell(p.y, this.minY);
    if (cx < 0 || cy < 0 || cx >= this.spanX || cy >= this.spanY) return false;
    // No edge runs through a cell that holds none, so the whole cell lies on one
    // side, as its middle does: its row's crossings settle it.
    if (!this.cells.has(cx * STRIDE + cy)) {
      const { xs, oddRings, outlineOdd } = this.row(cy);
      const x = this.minX + (cx + 0.5) * this.size;
      let lo = 0;
      let hi = xs.length;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (xs[mid] > x) hi = mid;
        else lo = mid + 1;
      }
      return outlineOdd[lo] === 1 && oddRings[lo] === 1;
    }
    const odd = this.oddRingsAt(p, cx, cy, -1);
    return odd.has(0) && odd.size === 1;
  }

  /**
   * The rings that the ray from `p` along the shorter way out of the grid
   * crosses an odd number of times, leaving out the edges of ring `skip`.
   */
  private oddRingsAt(p: Pt, cx: number, cy: number, skip: number): Set<number> {
    const ways = [
      { along: 'x', step: 1, cells: this.spanX - cx },
      { along: 'x', step: -1, cells: cx + 1 },
      { along: 'y', step: 1, cells: this.spanY - cy },
      { along: 'y', step: -1, cells: cy + 1 },
    ] as const;
    const way = ways.reduce((a, b) => (b.cells < a.cells ? b : a));
    const seen = new Set<number>();
    const odd = new Set<number>();
    for (let k = 0; k < way.cells; k++) {
      const ix = way.along === 'x' ? cx + way.step * k : cx;
      const iy = way.along === 'y' ? cy + way.step * k : cy;
      for (const e of this.read(ix * STRIDE + iy) ?? []) {
        if (seen.has(e) || this.ringOf[e] === skip) continue;
        seen.add(e);
        const f = this.next[e];
        // Swapping the axes for a vertical ray keeps one crossing test.
        const [u, v, au, av, bu, bv] =
          way.along === 'x'
            ? [p.x, p.y, this.xs[e], this.ys[e], this.xs[f], this.ys[f]]
            : [p.y, p.x, this.ys[e], this.xs[e], this.ys[f], this.xs[f]];
        if (av > v === bv > v) continue;
        const at = au + ((v - av) * (bu - au)) / (bv - av);
        if ((at - u) * way.step <= 0) continue;
        const ring = this.ringOf[e];
        if (odd.has(ring)) odd.delete(ring);
        else odd.add(ring);
      }
    }
    return odd;
  }

  /**
   * The signed distance from `p` to the pocket's edge. With `reach`, a caller
   * that wants only distances past `reach` on one `side` (1 outside, -1
   * inside) never searches far for the edge nearest a point deep on the other:
   * with no edge within `reach`, such a point reads as -Infinity outside-in,
   * or Infinity inside-out.
   */
  signedDistance(p: Pt, reach = Infinity, side: 1 | -1 = 1): number {
    let best = -1;
    let bestD2 = Infinity;
    let bestT = 0;
    let deepChecked = false;
    const consider = (e: number) => {
      const { d2, t } = this.toEdge(p.x, p.y, e);
      if (d2 < bestD2) {
        bestD2 = d2;
        best = e;
        bestT = t;
      }
    };
    const cx = this.cell(p.x, this.minX);
    const cy = this.cell(p.y, this.minY);
    const visit = (ix: number, iy: number) => {
      if (ix < 0 || iy < 0 || ix >= this.spanX || iy >= this.spanY) return;
      const list = this.cells.get(ix * STRIDE + iy);
      if (this.work !== undefined) this.charge(this.work, list);
      if (list) for (const e of list) consider(e);
    };
    // Square rings of cells outward from the point's own, from the first that
    // reaches the grid, until no cell further out can hold a nearer edge.
    const first = Math.max(0, -cx, cx - this.spanX + 1, -cy, cy - this.spanY + 1);
    const last = first + Math.max(this.spanX, this.spanY);
    for (let r = first; r <= last; r++) {
      if (r === 0) visit(cx, cy);
      for (let k = -r; k <= r && r > 0; k++) {
        visit(cx + k, cy - r);
        visit(cx + k, cy + r);
        if (k > -r && k < r) {
          visit(cx - r, cy + k);
          visit(cx + r, cy + k);
        }
      }
      if (best >= 0 && Math.sqrt(bestD2) <= r * this.size) break;
      // A point a few cells from an edge stops above; only one further in pays
      // for the ray. A point on the side that the caller does not want can never
      // read past `reach`, however near its edge, so its search ends here.
      if (!deepChecked && r >= DEEP_RINGS && (best < 0 || Math.sqrt(bestD2) > reach)) {
        const inside = this.contains(p);
        if (inside === (side === 1)) return inside ? -Infinity : Infinity;
        deepChecked = true;
      }
    }
    if (best < 0) return Infinity;
    const d = Math.sqrt(bestD2);
    if (d === 0) return 0;
    let inside: boolean;
    if (bestT > 0 && bestT < 1) {
      inside = this.leftOf(p.x, p.y, best);
    } else {
      // Nearest at a vertex: inside both edges at a convex one, either at a reflex one.
      const v = bestT === 0 ? best : this.next[best];
      const before = this.leftOf(p.x, p.y, this.prev[v]);
      const after = this.leftOf(p.x, p.y, v);
      inside = this.convex[v] === 1 ? before && after : before || after;
    }
    return inside ? -d : d;
  }
}

function ringsOf(region: Region): Pt[][] {
  return [region.outline, ...region.holes].map((ring) => [...ring]);
}

/**
 * A ring's curves as chords within `tolerance` of them. Unlike the editor's
 * flattening it keeps every point, however close: dropping near neighbours
 * would let a curve shorter than their spacing bow past its chords unseen.
 */
function curveChords(ring: readonly PathPoint[], tolerance: number): Pt[] {
  const out: Pt[] = [];
  const offChord = (p0: Pt, p1: Pt, c: Pt) => {
    const dx = p1.x - p0.x;
    const dy = p1.y - p0.y;
    const length = Math.hypot(dx, dy);
    return length > 0
      ? Math.abs((c.x - p0.x) * dy - (c.y - p0.y) * dx) / length
      : Math.hypot(c.x - p0.x, c.y - p0.y);
  };
  const mid = (a: Pt, b: Pt): Pt => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
  // Every point but the last, which starts the next segment.
  const split = (p0: Pt, c1: Pt, c2: Pt, p1: Pt, depth: number): void => {
    if (depth >= MAX_SPLITS || offChord(p0, p1, c1) + offChord(p0, p1, c2) <= tolerance) {
      out.push(p0);
      return;
    }
    const a = mid(p0, c1);
    const b = mid(c1, c2);
    const c = mid(c2, p1);
    const ab = mid(a, b);
    const bc = mid(b, c);
    const m = mid(ab, bc);
    split(p0, a, ab, m, depth + 1);
    split(m, bc, c, p1, depth + 1);
  };
  ring.forEach((p, i) => {
    const next = ring[(i + 1) % ring.length];
    if (!p.handleOut && !next.handleIn) {
      out.push(p);
      return;
    }
    const c1 = p.handleOut ? { x: p.x + p.handleOut.dx, y: p.y + p.handleOut.dy } : p;
    const c2 = next.handleIn
      ? { x: next.x + next.handleIn.dx, y: next.y + next.handleIn.dy }
      : next;
    split(p, c1, c2, next, 0);
  });
  return out;
}

/** The rings of a cleaned outline, as drawn and as the builder cuts them. */
function cleanedRingSets(cleaned: CleanedRings): Pt[][][] {
  const rings = [cleaned.path, ...cleaned.holes];
  return [
    rings.map((ring) => curveChords(ring, DRAWN_TOLERANCE_MM)),
    rings.map((ring) => flattenPathToPolyline(ring)),
  ];
}

/**
 * Measures cleaned outlines against one original, which is indexed and
 * sampled once however many outlines it measures.
 */
export class InwardGauge {
  private readonly original: PocketIndex;
  private readonly originalSamples: Pt[];
  private readonly work: GaugeWork | undefined;

  constructor(original: Region, work?: GaugeWork) {
    this.work = work;
    const rings = ringsOf(original);
    this.original = new PocketIndex(rings, work);
    this.originalSamples = rings.flatMap(samples);
  }

  /** Measured against a set of rings, the first the outline and the rest its islands. */
  private shortfall(rings: readonly (readonly Pt[])[]): number {
    const cleaned = new PocketIndex(rings, this.work);
    let worst = 0;
    for (const p of this.originalSamples) worst = Math.max(worst, cleaned.signedDistance(p, worst));
    for (const p of rings.flatMap(samples)) {
      worst = Math.max(worst, -this.original.signedDistance(p, worst, -1));
    }
    // Along an edge, the distance changes no faster than the edge runs, so a
    // shortfall between two points is at most half their spacing more than
    // theirs. Below that, only an exact test tells whether there is one; it
    // also catches outlines that meet edge on edge with the pocket on
    // opposite sides, which no distance shows.
    if (worst > SAMPLE_MM / 2 || this.holds(cleaned)) return worst;
    return worst + SAMPLE_MM / 2;
  }

  /**
   * Whether `cleaned` holds the whole original, exactly: no edge of one
   * crosses an edge of the other, no corner of the original or point just
   * inside its edges lies outside the cleaned pocket, and no corner of the
   * cleaned pocket or point just outside its edges lies inside the original.
   * The points beside the edges tell which side two edges that meet edge on
   * edge keep the pocket on.
   */
  private holds(cleaned: PocketIndex): boolean {
    const outsideCleaned = (p: Pt) => cleaned.signedDistance(p, ON_EDGE_MM) > ON_EDGE_MM;
    const insideOriginal = (p: Pt) => this.original.signedDistance(p, ON_EDGE_MM, -1) < -ON_EDGE_MM;
    return (
      !this.original.corners().some(outsideCleaned) &&
      !this.original.probes(PROBE_MM).some(outsideCleaned) &&
      !cleaned.corners().some(insideOriginal) &&
      !cleaned.probes(-PROBE_MM).some(insideOriginal) &&
      !this.original.edges().some(([a, b]) => cleaned.crosses(a, b))
    );
  }

  /** How far, in mm, the cleaned pocket falls inside the original, drawn or cut. */
  measure(cleaned: CleanedRings): number {
    return Math.max(...cleanedRingSets(cleaned).map((rings) => this.shortfall(rings)));
  }
}

/**
 * Whether each island of `region` lies inside its outline and apart from the
 * other islands, with no ring crossing or touching another. Only then does the gauge read
 * the region as the builder cuts it, the outline less the union of its islands.
 */
export function islandsApart(region: Region, work?: GaugeWork): boolean {
  return region.holes.length === 0 || new PocketIndex(ringsOf(region), work).ringsApart();
}

/**
 * How far, in mm, `cleaned` falls inside `original`, as drawn or as the
 * builder cuts it: 0 when the cleaned pocket holds the whole original. The
 * distance is measured at points 0.02 mm apart. When they find less than
 * half that spacing but an exact test finds the pocket does not hold the
 * original, half the spacing is added, so a pocket that fails to hold never
 * measures near 0.
 */
export function inwardDeviation(cleaned: CleanedRings, original: Region): number {
  return new InwardGauge(original).measure(cleaned);
}
