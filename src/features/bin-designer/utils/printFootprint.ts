/**
 * The outline a bin's shell is priced on: a rounded rectangle, or a
 * custom shape's mask outline, mirroring how the body builder draws each.
 */

import { GRIDFINITY } from '@/features/bin-designer/constants/gridfinity';
import { safeSectionRect, type TaperProfile } from '@/shared/generation/generatorConstants';
import { maskToPolygon, type CellMask, type MaskLoop } from '@/shared/utils/cellMask';

/** The body builder's corner-radius cap, as a fraction of the shorter side. */
const SECTION_RADIUS_FRACTION = 0.4;

/** A mask outline whose clamped radius falls below this is drawn sharp. */
const MIN_ARC_RADIUS_MM = 0.05;

export type RailSide = 'front' | 'back' | 'left' | 'right';

export interface ShellFootprint {
  /**
   * Section area `inset` inside the clearance outline, corners rounded to
   * `radius`; a custom shape's holes grow by the same inset at the box radius.
   */
  readonly section: (inset: number, radius: number) => number;
  /** The same without the holes: the outline a tray's lid wraps. */
  readonly outerSection: (inset: number, radius: number) => number;
  /** Straight runs a click rail may take, each before its corner allowance. */
  readonly railEdges: ReadonlyArray<{ readonly side: RailSide; readonly length: number }>;
  /** A custom shape, which the lid builder gives no relief, magnets or overhang. */
  readonly polygon: boolean;
}

export function roundedRectArea(w: number, d: number, r: number): number {
  return Math.max(0, w) * Math.max(0, d) - (4 - Math.PI) * r * r;
}

/**
 * Volume (mm³) of an outline swept down a taper profile, `to` a depth below its
 * top face. Simpson is exact here: the section is quadratic in an inset that
 * runs straight between the profile's points.
 */
export function sweptVolume(
  section: (inset: number) => number,
  profile: TaperProfile,
  to = Infinity
): number {
  let volume = 0;
  for (let i = 1; i < profile.length; i++) {
    const [top, insetAtTop] = profile[i - 1];
    const [end, insetAtEnd] = profile[i];
    const bottom = Math.min(end, to);
    if (bottom <= top) continue;
    const insetAtBottom = insetAtTop + ((insetAtEnd - insetAtTop) * (bottom - top)) / (end - top);
    const middle = section((insetAtTop + insetAtBottom) / 2);
    volume += ((bottom - top) / 6) * (section(insetAtTop) + 4 * middle + section(insetAtBottom));
  }
  return volume;
}

export interface LoftSection {
  readonly width: number;
  readonly depth: number;
  readonly radius: number;
}

/**
 * Volume (mm³) of a foot profile as the worker lofts it, `to` a depth below its
 * top face: ruled between the profile's sections, each clamped first to a size
 * that can be built. `area` measures one section.
 */
export function footLoftVolume(
  w: number,
  d: number,
  radius: number,
  profile: TaperProfile,
  area: (section: LoftSection) => number = ({ width, depth, radius: r }) =>
    roundedRectArea(width, depth, r),
  to = Infinity
): number {
  const sections = profile.map(([, inset]) =>
    safeSectionRect(w - 2 * inset, d - 2 * inset, radius - inset)
  );
  let volume = 0;
  for (let i = 1; i < profile.length; i++) {
    const [top] = profile[i - 1];
    const [end] = profile[i];
    const bottom = Math.min(end, to);
    if (bottom <= top) continue;
    const a = sections[i - 1];
    const b = sections[i];
    const at = (z: number): number => {
      const t = (z - top) / (end - top);
      return area({
        width: a.width + (b.width - a.width) * t,
        depth: a.depth + (b.depth - a.depth) * t,
        radius: a.radius + (b.radius - a.radius) * t,
      });
    };
    volume += ((bottom - top) / 6) * (at(top) + 4 * at((top + bottom) / 2) + at(bottom));
  }
  return volume;
}

export function rectFootprint(outerW: number, outerD: number): ShellFootprint {
  const section = (inset: number, radius: number): number => {
    const w = outerW - 2 * inset;
    const d = outerD - 2 * inset;
    const r = Math.max(0, Math.min(radius, SECTION_RADIUS_FRACTION * Math.min(w, d)));
    return Math.max(0, roundedRectArea(w, d, r));
  };
  return {
    section,
    outerSection: section,
    railEdges: [
      { side: 'front', length: outerW },
      { side: 'back', length: outerW },
      { side: 'left', length: outerD },
      { side: 'right', length: outerD },
    ],
    polygon: false,
  };
}

interface Loop {
  readonly area: number;
  readonly perimeter: number;
  readonly lengths: readonly number[];
  /** Per edge, the sum of its two end turns: +1 convex, -1 reflex. */
  readonly endTurns: readonly number[];
}

/** A CCW loop in mm, with what an axis-aligned inset does to each edge. */
function toLoop(points: MaskLoop, unitX: number, unitY: number): Loop {
  const pts = points.map((p) => ({ x: p.x * unitX, y: p.y * unitY }));
  const n = pts.length;
  const turn = (i: number): number => {
    const a = pts[(i - 1 + n) % n];
    const b = pts[i];
    const c = pts[(i + 1) % n];
    return Math.sign((b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x));
  };
  let area = 0;
  const lengths: number[] = [];
  const endTurns: number[] = [];
  for (let i = 0; i < n; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % n];
    area += a.x * b.y - b.x * a.y;
    lengths.push(Math.abs(b.x - a.x) + Math.abs(b.y - a.y));
    endTurns.push(turn(i) + turn((i + 1) % n));
  }
  return {
    area: Math.abs(area) / 2,
    perimeter: lengths.reduce((s, l) => s + l, 0),
    lengths,
    endTurns,
  };
}

/**
 * A loop moved `offset` inward (negative grows it), its corners rounded as the
 * mask drawing rounds them: to `radius`, clamped to half the shortest edge, and
 * sharp below the arc floor. Rounding takes a convex corner's tip and fills a
 * reflex one's, and a simple loop turns four times more convex than reflex.
 */
function offsetLoopRadius(loop: Loop, offset: number, radius: number): number {
  let shortest = Infinity;
  loop.lengths.forEach((len, i) => {
    shortest = Math.min(shortest, len - offset * loop.endTurns[i]);
  });
  const clamped = Math.min(radius, shortest / 2 - 0.01);
  return clamped < MIN_ARC_RADIUS_MM ? 0 : clamped;
}

function offsetLoopArea(loop: Loop, offset: number, radius: number): number {
  const r = offsetLoopRadius(loop, offset, radius);
  return loop.area - loop.perimeter * offset + 4 * offset * offset - (4 - Math.PI) * r * r;
}

/** A CCW loop keeps its material left of each edge, so the edge's wall faces right. */
function sideFacing(dx: number, dy: number): RailSide | null {
  if (dx > 0 && dy === 0) return 'front';
  if (dx < 0 && dy === 0) return 'back';
  if (dx === 0 && dy > 0) return 'right';
  if (dx === 0 && dy < 0) return 'left';
  return null;
}

export function maskFootprint(mask: CellMask, unitX: number, unitY: number): ShellFootprint {
  const [outerPoints, ...holePoints] = maskToPolygon(mask);
  const outer = toLoop(outerPoints, unitX, unitY);
  // Holes come back filled-on-left; reversed, each is the cavity it encloses.
  const holes = holePoints.map((h) => toLoop([...h].reverse(), unitX, unitY));
  const clearance = GRIDFINITY.TOLERANCE / 2;
  const box = GRIDFINITY.BOX_CORNER_RADIUS;

  const outerSection = (inset: number, radius: number): number =>
    Math.max(0, offsetLoopArea(outer, clearance + inset, Math.max(radius, MIN_ARC_RADIUS_MM)));
  const section = (inset: number, radius: number): number =>
    Math.max(
      0,
      outerSection(inset, radius) -
        holes.reduce((s, h) => s + offsetLoopArea(h, -(clearance + inset), box), 0)
    );

  const railEdges: { side: RailSide; length: number }[] = [];
  for (let i = 0; i < outerPoints.length; i++) {
    const a = outerPoints[i];
    const b = outerPoints[(i + 1) % outerPoints.length];
    const side = sideFacing(b.x - a.x, b.y - a.y);
    if (side) railEdges.push({ side, length: outer.lengths[i] });
  }

  return {
    section,
    outerSection,
    railEdges,
    polygon: true,
  };
}
