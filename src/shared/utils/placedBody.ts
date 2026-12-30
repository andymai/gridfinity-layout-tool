import type { Bin, Layout } from '@/core/types';
import { effectiveGridUnitMmY } from '@/core/types';
import { footprintRects } from './binShape';
import type { Footprint } from './binShape';
import { resolveBinOverhang } from './drawerMargin';
import type { MarginSides } from './drawerMargin';
import { linkedDesignFacts } from './linkedDesignFacts';
import { overhangInPlacement } from './placementTurn';
import { resolveOverhang } from './overhang';
import { leanOverhang, placedSlant } from './placedSlant';

/** A rectangle in mm from the front-left corner of the grid. */
export interface BodyRect {
  readonly x0: number;
  readonly x1: number;
  readonly y0: number;
  readonly y1: number;
}

const EPS = 1e-6;

/** A footprint whose outermost walls stand out by `sides` mm. A custom shape keeps its inner walls on the grid. */
export function grownRects(
  footprint: Footprint,
  sides: MarginSides,
  pitchX: number,
  pitchY: number
): BodyRect[] {
  const rects = footprintRects(footprint);
  const left = Math.min(...rects.map((r) => r.x));
  const right = Math.max(...rects.map((r) => r.x + r.width));
  const front = Math.min(...rects.map((r) => r.y));
  const back = Math.max(...rects.map((r) => r.y + r.depth));
  return rects.map((r) => ({
    x0: r.x * pitchX - (r.x - left < EPS ? sides.left : 0),
    x1: (r.x + r.width) * pitchX + (right - r.x - r.width < EPS ? sides.right : 0),
    y0: r.y * pitchY - (r.y - front < EPS ? sides.front : 0),
    y1: (r.y + r.depth) * pitchY + (back - r.y - r.depth < EPS ? sides.back : 0),
  }));
}

/**
 * How far a placed bin prints past its footprint: the placement's overhang, else
 * its design's. Only a parametric bin is rebuilt with a placement's overhang;
 * any other kind exports as stored.
 */
function placedSides(bin: Bin, layout: Layout): MarginSides {
  const facts =
    bin.linkedDesignId === undefined ? undefined : linkedDesignFacts(bin.linkedDesignId);
  const asStored = facts?.kind !== undefined && facts.kind !== 'bin';
  const placement = asStored ? null : resolveBinOverhang(bin, layout, facts?.kind);
  if (placement !== null || facts?.overhangMm === undefined) {
    return resolveOverhang(placement ?? undefined);
  }
  const { width = bin.width, depth = bin.depth } = facts;
  return overhangInPlacement(facts.overhangMm, bin, { width, depth });
}

export function placedBodyRects(bin: Bin, layout: Layout): BodyRect[] {
  return grownRects(bin, placedSides(bin, layout), layout.gridUnitMm, effectiveGridUnitMmY(layout));
}

export interface OutsideSize {
  readonly width: number;
  readonly depth: number;
  readonly leans: boolean;
}

export function placedOutsideMm(bin: Bin, layout: Layout): OutsideSize | null {
  const slant = placedSlant(bin, layout);
  const sides = slant ? leanOverhang(slant) : placedSides(bin, layout);
  const reachX = sides.left + sides.right;
  const reachY = sides.front + sides.back;
  if (reachX + reachY <= EPS) return null;
  return {
    width: bin.width * layout.gridUnitMm + reachX,
    depth: bin.depth * effectiveGridUnitMmY(layout) + reachY,
    leans: slant !== null,
  };
}

export function bodiesOverlap(a: BodyRect, b: BodyRect): boolean {
  return a.x0 < b.x1 - EPS && b.x0 < a.x1 - EPS && a.y0 < b.y1 - EPS && b.y0 < a.y1 - EPS;
}
