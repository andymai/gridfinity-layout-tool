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

/**
 * Whether the cut areas of two sets of rings overlap, given that no edges
 * cross. With no crossing, each ring lies wholly inside the other set's area
 * or wholly outside it, so one vertex of every ring decides: a shaped group
 * can have several separate pieces, and any one of them can be the one inside.
 * An island's ring counts as a hole, so a pocket placed in an island of
 * another is not inside it.
 */
export function enclosed(a: readonly (readonly Pt[])[], b: readonly (readonly Pt[])[]): boolean {
  const reaches = (from: readonly (readonly Pt[])[], into: readonly (readonly Pt[])[]) =>
    from.some((ring) => ring.length > 0 && insideRings(into, ring[0]));
  return reaches(a, b) || reaches(b, a);
}

function edgeDistance(rings: readonly (readonly Pt[])[], p: Pt): number {
  let least = Infinity;
  for (const ring of rings) {
    for (let i = 0; i < ring.length; i++) {
      least = Math.min(least, pointToSegment(p, ring[i], ring[(i + 1) % ring.length]));
    }
  }
  return least;
}

/** Distance to the nearest edge: positive inside the rings, negative outside. */
function depthIn(rings: readonly (readonly Pt[])[], p: Pt): number {
  const d = edgeDistance(rings, p);
  return insideRings(rings, p) ? d : -d;
}

// The search stops when no cell can hold a circle this much wider than the
// widest found, so a reading is at most this far short.
const WIDTH_PRECISION_MM = 0.01;
// A stored cutout has no size or point limit here, so a crafted outline could
// keep the search going for millions of cells. Past this many the widest
// circle found so far is the reading.
const MAX_PROBES = 4096;
// Cells per side of the first grid, at most, so a long thin overlap does not
// start with a cell for each millimetre of its length.
const MAX_GRID_CELLS = 64;

interface Cell {
  readonly x: number;
  readonly y: number;
  /** Half the side of the square cell. */
  readonly h: number;
  /** The most any circle centred in the cell can reach. */
  readonly bound: number;
}

/** A max-heap of cells by bound, so the search always splits the most promising one. */
class CellHeap {
  private readonly cells: Cell[] = [];

  get size(): number {
    return this.cells.length;
  }

  push(cell: Cell): void {
    const { cells } = this;
    cells.push(cell);
    let i = cells.length - 1;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (cells[parent].bound >= cell.bound) break;
      cells[i] = cells[parent];
      i = parent;
    }
    cells[i] = cell;
  }

  pop(): Cell | undefined {
    const { cells } = this;
    const top = cells[0];
    const last = cells.pop();
    if (cells.length === 0 || last === undefined) return top;
    let i = 0;
    for (;;) {
      const left = 2 * i + 1;
      if (left >= cells.length) break;
      const right = left + 1;
      const child = right < cells.length && cells[right].bound > cells[left].bound ? right : left;
      if (cells[child].bound <= last.bound) break;
      cells[i] = cells[child];
      i = child;
    }
    cells[i] = last;
    return top;
  }
}

/**
 * How far two cut areas overlap: the width of the widest circle that fits
 * inside both, 0 when they do not overlap. It reads a side-by-side overlap as
 * its depth, and a shape on top of its twin as the shape's full width.
 *
 * The depth inside both changes by at most the distance moved, so a cell can
 * hold no deeper point than its centre's depth plus its half-diagonal. The
 * search splits cells in order of that bound until none can beat the best.
 */
export function overlapDepth(a: readonly (readonly Pt[])[], b: readonly (readonly Pt[])[]): number {
  const boxA = boxOf(a);
  const boxB = boxOf(b);
  const minX = Math.max(boxA.minX, boxB.minX);
  const minY = Math.max(boxA.minY, boxB.minY);
  const width = Math.min(boxA.maxX, boxB.maxX) - minX;
  const height = Math.min(boxA.maxY, boxB.maxY) - minY;
  if (!(width > 0 && height > 0) || !Number.isFinite(width + height)) return 0;

  let probes = 0;
  let best = -Infinity;
  const heap = new CellHeap();
  const probe = (x: number, y: number, h: number): void => {
    probes++;
    const p = { x, y };
    const r = Math.min(depthIn(a, p), depthIn(b, p));
    best = Math.max(best, r);
    heap.push({ x, y, h, bound: r + h * Math.SQRT2 });
  };
  const side = Math.max(Math.min(width, height), Math.max(width, height) / MAX_GRID_CELLS);
  // Counted, not stepped: far from the origin, adding a small side to a
  // coordinate can round back to the same value.
  const cols = Math.min(MAX_GRID_CELLS, Math.ceil(width / side));
  const rows = Math.min(MAX_GRID_CELLS, Math.ceil(height / side));
  for (let i = 0; i < cols; i++) {
    for (let j = 0; j < rows; j++)
      probe(minX + (i + 0.5) * side, minY + (j + 0.5) * side, side / 2);
  }
  probe(minX + width / 2, minY + height / 2, 0);
  for (let next = heap.pop(); next && probes < MAX_PROBES; next = heap.pop()) {
    if (2 * (next.bound - best) <= WIDTH_PRECISION_MM) break;
    const h = next.h / 2;
    probe(next.x - h, next.y - h, h);
    probe(next.x + h, next.y - h, h);
    probe(next.x - h, next.y + h, h);
    probe(next.x + h, next.y + h, h);
  }
  return Math.max(0, 2 * best);
}
