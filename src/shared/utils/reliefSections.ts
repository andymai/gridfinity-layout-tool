/**
 * Which squares of a relief a finished part has room for, read from sections
 * through it. A section is a plane beside the surface that carries the relief.
 */

export interface ReliefSection {
  /** Loose edges as x, y pairs, two points each. Together they close every outline. */
  readonly edges: readonly number[];
  /** Whether a square needs material here, or needs this plane to be empty. */
  readonly solid: boolean;
  /** Smooth border along each edge (mm). */
  readonly gapMm: number;
}

/** Squares stand on their corners, with their middles where `p + q` is even. */
export interface ReliefLattice {
  readonly left: number;
  readonly front: number;
  /** Half diagonals of one square (mm). */
  readonly rx: number;
  readonly ry: number;
  readonly columns: number;
  readonly rows: number;
}

export type Point = readonly [number, number];

/** Distance from a point to the segment from `a` to `b`. */
export function toSegment([x, y]: Point, [ax, ay]: Point, [bx, by]: Point): number {
  const [dx, dy] = [bx - ax, by - ay];
  const length2 = dx * dx + dy * dy;
  const t = length2 === 0 ? 0 : ((x - ax) * dx + (y - ay) * dy) / length2;
  const at = Math.min(1, Math.max(0, t));
  return Math.hypot(x - ax - dx * at, y - ay - dy * at);
}

/** Whether an edge comes nearer than `gap` to the square round (0, 0). */
function crowds(a: Point, b: Point, rx: number, ry: number, gap: number): boolean {
  const reach = (t: number): number =>
    Math.abs(a[0] + (b[0] - a[0]) * t) / rx + Math.abs(a[1] + (b[1] - a[1]) * t) / ry;
  const turns = [0, 1, a[0] / (a[0] - b[0]), a[1] / (a[1] - b[1])];
  if (turns.some((t) => t >= 0 && t <= 1 && reach(t) < 1)) return true;
  const corners: readonly Point[] = [
    [rx, 0],
    [-rx, 0],
    [0, ry],
    [0, -ry],
  ];
  return (
    corners.some((corner) => toSegment(corner, a, b) < gap) ||
    [a, b].some(([x, y]) => toSegment([Math.abs(x), Math.abs(y)], corners[0], corners[2]) < gap)
  );
}

/** Clears each square of `kept` that `section` has no room for. */
export function applySection(
  kept: Uint8Array,
  { left, front, rx, ry, columns, rows }: ReliefLattice,
  { edges, solid, gapMm }: ReliefSection
): void {
  const at = (p: number, q: number): number => q * (columns + 1) + p;
  const span = (low: number, high: number, half: number, last: number): [number, number] => [
    Math.max(1, Math.ceil((low - gapMm) / half - 1)),
    Math.min(last - 1, Math.floor((high + gapMm) / half + 1)),
  ];
  const crossings = Array.from({ length: rows }, (): number[] => []);
  for (let i = 0; i < edges.length; i += 4) {
    const [ax, ay] = [edges[i] - left, edges[i + 1] - front];
    const [bx, by] = [edges[i + 2] - left, edges[i + 3] - front];
    const [low, high] = [Math.min(ay, by), Math.max(ay, by)];
    const [q0, q1] = span(low, high, ry, rows);
    const [p0, p1] = span(Math.min(ax, bx), Math.max(ax, bx), rx, columns);
    for (let q = q0; q <= q1; q++) {
      const middle = q * ry;
      // Counts a shared corner once, so that a row through it stays closed.
      if (middle >= low && middle < high) {
        crossings[q].push(ax + ((bx - ax) * (middle - ay)) / (by - ay));
      }
      for (let p = p0; p <= p1; p++) {
        if (kept[at(p, q)] === 0) continue;
        const x = p * rx;
        if (crowds([ax - x, ay - middle], [bx - x, by - middle], rx, ry, gapMm)) {
          kept[at(p, q)] = 0;
        }
      }
    }
  }
  crossings.forEach((row, q) => {
    row.sort((a, b) => a - b);
    let passed = 0;
    for (let p = 1; p < columns; p++) {
      while (passed < row.length && row[passed] < p * rx) passed++;
      if ((passed % 2 === 1) !== solid) kept[at(p, q)] = 0;
    }
  });
}
