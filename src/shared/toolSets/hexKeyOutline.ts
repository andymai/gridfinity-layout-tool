import type { OutlineRing } from '@/shared/utils/cutoutOutline';

export interface HexKeyDims {
  /** Width across flats, the key's size. */
  readonly acrossFlatsMm: number;
  /**
   * The largest width across corners: the arm's width lying on a flat, and its
   * height lying on a corner, so it sizes the pocket either way.
   */
  readonly acrossCornersMm: number;
  /** From the outside of the short arm to the long arm's tip. */
  readonly longArmMm: number;
  /** From the outside of the long arm to the short arm's tip. */
  readonly shortArmMm: number;
}

const ARC_SEGMENTS = 8;
/**
 * ISO 2936 and ASME B18.3 set the inside bend radius at no less than the
 * key's size, so the outside of the bend is at least twice the size round:
 * no conforming key reaches past a pocket corner rounded that much.
 */
const OUTER_BEND_RATIO = 2;
/**
 * Neither standard caps the bend, and a wider bend puts more steel into the
 * inside corner. The pocket clears half as much again as the smallest bend.
 */
const INNER_BEND_RATIO = 1.5;

/** How far along the long arm, from the outside corner, the bend ends and the arm runs straight. */
export function hexKeyStraightFrom(dims: HexKeyDims): number {
  return dims.acrossCornersMm + dims.acrossFlatsMm * INNER_BEND_RATIO;
}

const at = (cx: number, cy: number, r: number, deg: number): [number, number] => [
  cx + r * Math.cos((deg * Math.PI) / 180),
  cy + r * Math.sin((deg * Math.PI) / 180),
];

/** An arc through its points: its chords fall inside the circle. */
function arcThrough(
  cx: number,
  cy: number,
  r: number,
  fromDeg: number,
  toDeg: number
): OutlineRing {
  const step = (toDeg - fromDeg) / ARC_SEGMENTS;
  return Array.from({ length: ARC_SEGMENTS + 1 }, (_, i) => at(cx, cy, r, fromDeg + i * step));
}

/**
 * An arc around the circle, every chord tangent to it, so a key bent at this
 * radius stays inside the pocket. The first and last points sit on the
 * straight edges the arc joins.
 */
function arcAround(cx: number, cy: number, r: number, fromDeg: number, toDeg: number): OutlineRing {
  const step = (toDeg - fromDeg) / ARC_SEGMENTS;
  const reach = r / Math.cos(((step / 2) * Math.PI) / 180);
  return Array.from({ length: ARC_SEGMENTS }, (_, i) =>
    at(cx, cy, reach, fromDeg + (i + 0.5) * step)
  );
}

/**
 * The top-down outline of an L-shaped hex key lying flat, as one
 * counter-clockwise ring for a pocket: the outside corner at the origin, the
 * long arm along +x and the short arm along +y. Null when the dimensions cannot
 * describe a key (an arm too short for its bend).
 */
export function hexKeyOutline(dims: HexKeyDims): OutlineRing | null {
  const { acrossFlatsMm: s, acrossCornersMm: w, longArmMm: long, shortArmMm: short } = dims;
  if (![s, w, long, short].every(Number.isFinite) || s <= 0 || w < s) return null;
  const outer = s * OUTER_BEND_RATIO;
  const inner = s * INNER_BEND_RATIO;
  if (w + inner >= Math.min(long, short) || outer >= Math.min(long, short)) return null;

  return [
    [long, 0],
    [long, w],
    ...arcThrough(w + inner, w + inner, inner, 270, 180),
    [w, short],
    [0, short],
    ...arcAround(outer, outer, outer, 180, 270),
  ];
}
