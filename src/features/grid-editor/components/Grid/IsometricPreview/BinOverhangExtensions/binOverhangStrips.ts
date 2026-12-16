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
 * All axes are in the preview's grid-unit scene space: X/Y match the bin
 * positions, and Z/height are height-units already scaled into that space by
 * `heightToGridScale`. Overhang is converted mm → grid units per axis, via
 * `gridUnitMm` across and `gridUnitMmY` in depth.
 */

import { resolveBinOverhang } from '@/shared/utils/drawerMargin';
import type { OverhangLayout, OverhangSource } from '@/shared/utils/drawerMargin';
import { overhangBaseSides, resolveOverhang, taperInsetAt } from '@/shared/utils/overhang';
import type { ResolvedOverhang, ResolvedTaper } from '@/shared/utils/overhang';
import type { ItemKind } from '@/shared/types/item';

export interface OverhangStripBin {
  readonly id: string;
  /** The bin as the layout places it: its grid-unit X/Y are the scene's, its height is not. */
  readonly placed: OverhangSource;
  /** Layer base, grid-unit scene space. */
  readonly z: number;
  /** Bin height in grid-unit scene space (height-units × heightToGridScale). */
  readonly height: number;
  /**
   * Height of the drawn body's underside above `z`, scene space: the top of a
   * socketed bin's feet, 0 for a body that stands on the floor. Omitted = 0.
   */
  readonly bodyBase?: number;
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

const FILLET_STEPS = 8;

type Sides = Pick<ResolvedOverhang, 'left' | 'right' | 'front' | 'back'>;

/** How far the body reaches out at one height, in grid units. */
interface Reach extends Sides {
  readonly z: number;
}

/** Heights (mm above the body's underside) where a tapered wall changes direction. */
function taperHeights(taper: ResolvedTaper, wallMm: number): number[] {
  const band = Math.min(taper.bandHeight, wallMm);
  const steps = taper.profile === 'fillet' ? FILLET_STEPS : 1;
  return Array.from({ length: steps + 1 }, (_, i) => (band * i) / steps);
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

  const bodyBase = Math.max(0, bin.bodyBase ?? 0);
  if (bin.height <= (overhang.feet ? 0 : bodyBase)) return [];
  const wallMm = Math.max(0, bin.height - bodyBase) * gridUnitMm;
  const { taper } = overhang;
  const sidesAt = (mm: number): Sides => {
    if (!taper) return overhang;
    const at = (side: keyof Sides): number =>
      overhang[side] - taperInsetAt(taper, taper[side], mm, wallMm);
    return { left: at('left'), right: at('right'), front: at('front'), back: at('back') };
  };
  const bends = taper ? taperHeights(taper, wallMm) : [0];
  const heights = bends[bends.length - 1] < wallMm ? [...bends, wallMm] : bends;
  const reaches = heights.map((mm) => reachAt(bin.z + bodyBase + mm / gridUnitMm, sidesAt(mm)));
  if (overhang.feet && bodyBase > 0) reaches.unshift(reachAt(bin.z, overhangBaseSides(overhang)));

  const { x, y, width, depth } = bin.placed;
  const rim = reaches[reaches.length - 1];
  const strips: OverhangStrip[] = [];
  const add = (side: keyof Sides, outline: (r: Reach) => Omit<StripOutline, 'z'>): void => {
    if (rim[side] <= 0) return;
    const outlines = reaches.map((r) => ({ z: r.z, ...outline(r) }));
    strips.push(strip(`${bin.id}-${side[0]}`, outlines));
  };
  // The side strips take the full extended depth, so front/back fill only the bin's own width.
  const span = (r: Reach) => ({ y0: y - r.front, y1: y + depth + r.back });
  add('left', (r) => ({ x0: x - r.left, x1: x + OVERLAP, ...span(r) }));
  add('right', (r) => ({ x0: x + width - OVERLAP, x1: x + width + r.right, ...span(r) }));
  add('front', (r) => ({ x0: x, x1: x + width, y0: y - r.front, y1: y + OVERLAP }));
  add('back', (r) => ({ x0: x, x1: x + width, y0: y + depth - OVERLAP, y1: y + depth + r.back }));
  return strips;
}
