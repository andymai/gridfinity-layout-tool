/**
 * Pure geometry for the 3D overhang extension of a bin.
 *
 * A bin grows outward either into the drawer margin on edges it abuts or
 * by an explicit per-placement overhang from "Expand to Fit"; both arrive here
 * already reconciled by `resolveBinOverhang`. Rather than rebuild the merged bin
 * geometry, the extension is drawn as up to four solid strips filling the space
 * around the bin — left/right strips span the full (extended) depth so they also
 * cover the corners, and front/back strips fill only the bin's width. Strips
 * overlap the bin body by a hair so their inner faces sit inside the solid (no
 * coincident-face flicker).
 *
 * The generator grows only the body, so a strip hangs from the body's underside
 * (`bodyBase`), above the feet and clear of the baseplate margin beneath it. The
 * exception is an overhang with `feet`, whose foot lattice fills the over-tiled
 * margin down to the floor.
 *
 * A tapered wall reaches its overhang at the rim only. Its strips follow the
 * lean from `taperInsetAt`, the curve that the export builds.
 *
 * A custom shape grows only at its outermost cells, so each rectangle of its
 * cells hangs strips from the sides that stand on the shape's outer edge.
 *
 * All axes are in the preview's grid-unit scene space: X/Y match the bin
 * positions, and Z/height are height-units already scaled into that space by
 * `heightToGridScale`. Overhang is converted mm → grid units per axis, via
 * `gridUnitMm` across and `gridUnitMmY` in depth.
 */

import { footprintRects } from '@/shared/utils/binShape';
import type { FootprintRect } from '@/shared/utils/binShape';
import type { DesignBody } from '@/shared/utils/designBody';
import { resolveBinOverhang } from '@/shared/utils/drawerMargin';
import type { OverhangLayout, OverhangSource } from '@/shared/utils/drawerMargin';
import {
  overhangBaseSides,
  resolveOverhang,
  taperBandLevels,
  taperInsetAt,
} from '@/shared/utils/overhang';
import type { ResolvedOverhang } from '@/shared/utils/overhang';
import type { ItemKind } from '@/shared/types/item';

export interface OverhangStripBin {
  readonly id: string;
  /** The bin as the layout places it: its grid-unit X/Y are the scene's, its height is not. */
  readonly placed: OverhangSource;
  /** Layer base, grid-unit scene space. */
  readonly z: number;
  /** What is drawn for the bin: its design's body, or the plain box. */
  readonly body: DesignBody;
  /** Kind of the linked design; absent = parametric bin or unlinked. */
  readonly linkedKind?: ItemKind;
}

export interface OverhangStripLayout extends OverhangLayout {
  readonly gridUnitMm: number;
  /** Y-axis cell pitch (mm). Defaults to `gridUnitMm` for a square grid. */
  readonly gridUnitMmY?: number;
}

/** The rectangle a strip fills at one height, grid-unit scene space. */
export interface StripOutline {
  readonly z: number;
  readonly x0: number;
  readonly x1: number;
  readonly y0: number;
  readonly y1: number;
}

export interface OverhangStrip {
  readonly key: string;
  /** Center of the strip's bounding box in grid-unit scene space. */
  readonly position: readonly [number, number, number];
  /** Bounding box size [width, depth, height]. */
  readonly size: readonly [number, number, number];
  /** From the foot to the rim, with straight walls between them. */
  readonly outlines: readonly StripOutline[];
}

/** Slight inset (grid units) into the bin so strip inner faces aren't coincident. */
const OVERLAP = 0.02;

type Sides = Pick<ResolvedOverhang, 'left' | 'right' | 'front' | 'back'>;

/** How far the body reaches out at one height, in grid units. */
interface Reach extends Sides {
  readonly z: number;
}

function strip(key: string, outlines: readonly StripOutline[]): OverhangStrip {
  // The rim is the widest: a wall only leans outward on its way up.
  const foot = outlines[0];
  const rim = outlines[outlines.length - 1];
  return {
    key,
    position: [(rim.x0 + rim.x1) / 2, (rim.y0 + rim.y1) / 2, (foot.z + rim.z) / 2],
    size: [rim.x1 - rim.x0, rim.y1 - rim.y0, rim.z - foot.z],
    outlines,
  };
}

export function buildBinOverhangStrips(
  bin: OverhangStripBin,
  layout: OverhangStripLayout
): OverhangStrip[] {
  const { gridUnitMm, gridUnitMmY = gridUnitMm } = layout;
  if (gridUnitMm <= 0 || gridUnitMmY <= 0) return [];
  const config = resolveBinOverhang(bin.placed, layout, bin.linkedKind);
  if (!config) return [];
  const overhang = resolveOverhang(config);
  // Scene space is grid units on both axes, so each axis divides by its own
  // pitch: on a 42×21 grid the same mm of depth overhang is twice the fraction
  // of a cell that it would be across the width.
  const reachAt = (z: number, sides: Sides): Reach => ({
    z,
    left: sides.left / gridUnitMm,
    right: sides.right / gridUnitMm,
    front: sides.front / gridUnitMmY,
    back: sides.back / gridUnitMmY,
  });

  const { baseMm, heightMm: wallMm, wallThicknessMm } = bin.body;
  if (wallMm <= 0) return [];
  const { taper } = overhang;
  const sidesAt = (mm: number): Sides => {
    if (!taper) return overhang;
    const at = (side: keyof Sides): number =>
      overhang[side] - taperInsetAt(taper, taper[side], mm, wallMm);
    return { left: at('left'), right: at('right'), front: at('front'), back: at('back') };
  };
  const bends = taper ? taperBandLevels(taper, wallMm, wallThicknessMm) : [0];
  const heights = bends[bends.length - 1] < wallMm ? [...bends, wallMm] : bends;
  const reaches = heights.map((mm) => reachAt(bin.z + (baseMm + mm) / gridUnitMm, sidesAt(mm)));
  if (overhang.feet && baseMm > 0) reaches.unshift(reachAt(bin.z, overhangBaseSides(overhang)));

  const rects = footprintRects(bin.placed);
  const x0 = Math.min(...rects.map((r) => r.x));
  const x1 = Math.max(...rects.map((r) => r.x + r.width));
  const y0 = Math.min(...rects.map((r) => r.y));
  const y1 = Math.max(...rects.map((r) => r.y + r.depth));
  const at = (a: number, b: number): boolean => Math.abs(a - b) < 1e-6;
  return rects.flatMap((rect, i) => {
    const outer = {
      left: at(rect.x, x0),
      right: at(rect.x + rect.width, x1),
      front: at(rect.y, y0),
      back: at(rect.y + rect.depth, y1),
    };
    const own = reaches.map((r) => ({
      z: r.z,
      left: outer.left ? r.left : 0,
      right: outer.right ? r.right : 0,
      front: outer.front ? r.front : 0,
      back: outer.back ? r.back : 0,
    }));
    return rectStrips(bin.id, i === 0 ? '' : String(i), rect, own);
  });
}

function rectStrips(
  id: string,
  suffix: string,
  { x, y, width, depth }: FootprintRect,
  reaches: readonly Reach[]
): OverhangStrip[] {
  const rim = reaches[reaches.length - 1];
  const strips: OverhangStrip[] = [];
  const add = (side: keyof Sides, outline: (r: Reach) => Omit<StripOutline, 'z'>): void => {
    if (rim[side] <= 0) return;
    const outlines = reaches.map((r) => ({ z: r.z, ...outline(r) }));
    strips.push(strip(`${id}-${side[0]}${suffix}`, outlines));
  };
  // The side strips take the full extended depth, so front/back fill only the bin's own width.
  const span = (r: Reach) => ({ y0: y - r.front, y1: y + depth + r.back });
  add('left', (r) => ({ x0: x - r.left, x1: x + OVERLAP, ...span(r) }));
  add('right', (r) => ({ x0: x + width - OVERLAP, x1: x + width + r.right, ...span(r) }));
  add('front', (r) => ({ x0: x, x1: x + width, y0: y - r.front, y1: y + OVERLAP }));
  add('back', (r) => ({ x0: x, x1: x + width, y0: y + depth - OVERLAP, y1: y + depth + r.back }));
  return strips;
}
