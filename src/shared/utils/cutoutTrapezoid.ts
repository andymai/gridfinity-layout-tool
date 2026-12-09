/**
 * Pure geometry for trapezoid cutouts, so the generation worker and the
 * editor build one outline.
 *
 * Local frame: mm, Y-up, centred on the cutout's box. The top end is local +Y.
 * The shape is symmetric about its own Y axis, which is what lets the editor
 * mirror it by turning it, as it does a rectangle.
 *
 * Growing an outline (clearance, an entry edge) moves every edge out by the
 * same distance. A sharp corner stays sharp, and a rounded one keeps its
 * centre and grows its radius, so the outline at every height of a lofted
 * entry edge has the same corners.
 */

/** The taper a trapezoid without one cuts with: its top end half as wide as its bottom. */
export const DEFAULT_TRAPEZOID_TAPER = 0.5;

/**
 * Largest `Cutout.taper` either way, so the narrow end keeps a twentieth of the
 * width. Mirrored in `api/_lib/designerValidationConstants.ts`.
 */
export const MAX_TRAPEZOID_TAPER = 0.95;

export interface TrapezoidPoint {
  readonly x: number;
  readonly y: number;
}

export interface TrapezoidSource {
  readonly width: number;
  readonly depth: number;
  readonly taper?: number;
  readonly cornerRadius: number;
}

/** The taper a trapezoid is cut with: absent or non-finite reads as the default, the rest is clamped. */
export function resolveTrapezoidTaper(taper: number | undefined): number {
  if (taper === undefined || !Number.isFinite(taper)) return DEFAULT_TRAPEZOID_TAPER;
  return Math.max(-MAX_TRAPEZOID_TAPER, Math.min(MAX_TRAPEZOID_TAPER, taper));
}

export interface TrapezoidEnds {
  /** Width of the local +Y end, in mm. */
  readonly top: number;
  /** Width of the local -Y end, in mm. */
  readonly bottom: number;
}

export function trapezoidEnds(c: Pick<TrapezoidSource, 'width' | 'taper'>): TrapezoidEnds {
  const taper = resolveTrapezoidTaper(c.taper);
  return taper >= 0
    ? { top: c.width * (1 - taper), bottom: c.width }
    : { top: c.width, bottom: c.width * (1 + taper) };
}

/** The `width` and `taper` that give two end widths. The wider end sets the width. */
export function trapezoidFromEnds(top: number, bottom: number): { width: number; taper: number } {
  const width = Math.max(top, bottom);
  if (!(width > 0)) return { width: 0, taper: 0 };
  const taper = top <= bottom ? 1 - top / bottom : bottom / top - 1;
  return { width, taper: resolveTrapezoidTaper(taper) };
}

interface Sharp {
  readonly top: number;
  readonly bottom: number;
  readonly length: number;
}

/** dx/dy of the right side, and the length of the side per unit of height. */
function sideSlope(s: Sharp): { readonly b: number; readonly k: number } {
  const b = (s.top - s.bottom) / (2 * s.length);
  return { b, k: Math.hypot(1, b) };
}

/** Every edge moved out by `grow`, the corners mitred. */
function grownSharp(s: Sharp, grow: number): Sharp {
  if (grow === 0) return s;
  const { b, k } = sideSlope(s);
  return {
    top: s.top + 2 * grow * (k + b),
    bottom: s.bottom + 2 * grow * (k - b),
    length: s.length + 2 * grow,
  };
}

/**
 * The fillet a corner takes is `radius / tan(angle / 2)` along each edge it
 * meets, which is `k - b` per mm of radius at a bottom corner and `k + b` at a
 * top one. The largest radius leaves no straight span on the shortest edge.
 */
function maxRadius(s: Sharp): number {
  const { b, k } = sideSlope(s);
  return Math.min(s.bottom / (2 * (k - b)), s.top / (2 * (k + b)), s.length / 2);
}

/** Kept off the largest radius, so every edge keeps a straight span for the kernel to draw. */
const RADIUS_MARGIN_MM = 0.01;

function fittedRadius(s: Sharp, requested: number): number {
  if (!(requested > 0)) return 0;
  return Math.max(0, Math.min(requested, maxRadius(s) - RADIUS_MARGIN_MM));
}

/** The largest corner radius the trapezoid cuts; a bigger one is cut at this. */
export function trapezoidMaxCornerRadius(c: Omit<TrapezoidSource, 'cornerRadius'>): number {
  if (!(c.width > 0) || !(c.depth > 0)) return 0;
  return fittedRadius({ ...trapezoidEnds(c), length: c.depth }, Infinity);
}

export interface TrapezoidCorner {
  /** The corner's fillet centre; the corner itself when it is sharp. */
  readonly centre: TrapezoidPoint;
  /** 0 for a sharp corner. */
  readonly radius: number;
  /** Where the fillet leaves the edge coming in. The corner itself when sharp. */
  readonly from: TrapezoidPoint;
  /** Where the fillet meets the edge going out. The corner itself when sharp. */
  readonly to: TrapezoidPoint;
}

/**
 * The four corners counter-clockwise from the bottom-left, with every edge
 * moved out by `grow` mm. Null for a cutout with no size.
 */
export function trapezoidCorners(c: TrapezoidSource, grow = 0): TrapezoidCorner[] | null {
  if (!(c.width > 0) || !(c.depth > 0)) return null;
  const nominal: Sharp = { ...trapezoidEnds(c), length: c.depth };
  const g = Math.max(0, grow);
  const fitted = fittedRadius(nominal, c.cornerRadius);
  const s = grownSharp(nominal, g);
  const r = fitted > 0 ? fitted + g : 0;
  const { b, k } = sideSlope(s);
  const hl = s.length / 2;
  const vertices: TrapezoidPoint[] = [
    { x: -s.bottom / 2, y: -hl },
    { x: s.bottom / 2, y: -hl },
    { x: s.top / 2, y: hl },
    { x: -s.top / 2, y: hl },
  ];
  // Outward normal of the edge from vertex i to vertex i + 1; walking
  // counter-clockwise, its direction is the normal turned a quarter left.
  const normals: TrapezoidPoint[] = [
    { x: 0, y: -1 },
    { x: 1 / k, y: -b / k },
    { x: 0, y: 1 },
    { x: -1 / k, y: -b / k },
  ];
  const tangent = [k - b, k - b, k + b, k + b];
  return vertices.map((v, i) => {
    const nIn = normals[(i + 3) % 4];
    const nOut = normals[i];
    const reach = tangent[i] * r;
    const from = { x: v.x + nIn.y * reach, y: v.y - nIn.x * reach };
    const to = { x: v.x - nOut.y * reach, y: v.y + nOut.x * reach };
    return { centre: { x: from.x - nIn.x * r, y: from.y - nIn.y * r }, radius: r, from, to };
  });
}

export interface TrapezoidOutlineOptions {
  /** Arc samples per full turn; each corner takes its share. */
  readonly segmentsPerTurn?: number;
  /**
   * Push each sampled arc out until its chords lie on or outside the true arc,
   * for a reader that needs a ring covering the whole shape.
   */
  readonly circumscribe?: boolean;
}

const DEFAULT_SEGMENTS_PER_TURN = 64;

/**
 * The outline as a counter-clockwise ring, every edge moved out by `grow` mm.
 * A rounded corner is sampled along its arc. Null for a cutout with no size.
 */
export function trapezoidOutline(
  c: TrapezoidSource,
  grow = 0,
  options: TrapezoidOutlineOptions = {}
): TrapezoidPoint[] | null {
  const corners = trapezoidCorners(c, grow);
  if (!corners) return null;
  const step = (2 * Math.PI) / (options.segmentsPerTurn ?? DEFAULT_SEGMENTS_PER_TURN);
  const ring: TrapezoidPoint[] = [];
  for (const corner of corners) {
    if (corner.radius <= 0) {
      ring.push(corner.from);
      continue;
    }
    const { centre, radius } = corner;
    const start = Math.atan2(corner.from.y - centre.y, corner.from.x - centre.x);
    let end = Math.atan2(corner.to.y - centre.y, corner.to.x - centre.x);
    if (end < start) end += 2 * Math.PI;
    const segments = Math.max(1, Math.ceil((end - start) / step - 1e-9));
    const turn = (end - start) / segments;
    const r = options.circumscribe ? radius / Math.cos(turn / 2) : radius;
    for (let j = 0; j <= segments; j++) {
      const a = start + turn * j;
      ring.push({ x: centre.x + r * Math.cos(a), y: centre.y + r * Math.sin(a) });
    }
  }
  return ring;
}

/** The box of the outline grown by `grow` mm, which a mitred corner can push past `width + 2·grow`. */
export function trapezoidBox(c: TrapezoidSource, grow: number): { width: number; depth: number } {
  const corners = trapezoidCorners(c, grow);
  if (!corners) return { width: c.width, depth: c.depth };
  let half = 0;
  for (const { centre, radius } of corners) half = Math.max(half, Math.abs(centre.x) + radius);
  return { width: 2 * half, depth: c.depth + 2 * Math.max(0, grow) };
}
