/**
 * Geometry for the overhang-section hover highlight (see OverhangHighlight).
 *
 * Pure box math, kept out of the R3F component so coordinate correctness is
 * unit-testable without a WebGL context. The bin is centered at the origin in
 * XY (matching FootprintGrid/BinMesh): `left`/`right` are −X/+X walls,
 * `front`/`back` are −Y/+Y walls, Z is height with z=0 at the bottom of the feet.
 *
 * The wall/overhang region spans `[wallBottomZ, wallTopZ]` — the flat bottom
 * under the overhang sits at the socket top, so wall sides start above the
 * feet, not at z=0. The feet ring lives in the socket zone `[0, wallBottomZ]`.
 */

import type { OverhangHighlightSide } from '@/features/bin-designer/types';
import type { MaskEdgeMm, MaskSideKey } from '@/shared/utils/maskEdgeGeometry';
import { outermostEdgeForSide } from '@/shared/utils/maskEdgeGeometry';
import { GRIDFINITY } from '@/shared/constants/bin';

export interface HighlightBox {
  readonly center: readonly [number, number, number];
  readonly size: readonly [number, number, number];
}

export interface OverhangHighlightInput {
  /** Outer footprint width in mm (X extent), tolerance-adjusted. */
  readonly outerW: number;
  /** Outer footprint depth in mm (Y extent), tolerance-adjusted. */
  readonly outerD: number;
  /** Z of the overhang region's flat bottom (socket top; 0 for a flat base). */
  readonly wallBottomZ: number;
  /** Z of the body top including the stacking lip. */
  readonly wallTopZ: number;
  /** Per-side outward overhang in mm. */
  readonly overhang: {
    readonly left: number;
    readonly right: number;
    readonly front: number;
    readonly back: number;
  };
  /** The edges of a custom shape on the grid. Absent for a rectangle. */
  readonly edges?: readonly MaskEdgeMm[];
}

/** One wall that a side's overhang moves: its centre and length along the side, and where its face stands. */
interface WallRun {
  readonly along: number;
  readonly length: number;
  readonly face: number;
}

/** Every wall on the outermost edge of a custom shape's side: a U has two at its open end. */
function shapeRuns(side: MaskSideKey, edges: readonly MaskEdgeMm[]): WallRun[] {
  const outermost = outermostEdgeForSide(edges, side);
  if (!outermost) return [];
  const across = side === 'left' || side === 'right' ? 'midX' : 'midY';
  const along = across === 'midX' ? 'midY' : 'midX';
  const outward = side === 'right' || side === 'back' ? 1 : -1;
  return edges
    .filter(
      (e) =>
        e.loop === 0 &&
        e.dirX === outermost.dirX &&
        e.dirY === outermost.dirY &&
        Math.abs(e[across] - outermost[across]) < 1e-6
    )
    .map((e) => ({
      along: e[along],
      length: e.length - GRIDFINITY.TOLERANCE,
      face: e[across] - (outward * GRIDFINITY.TOLERANCE) / 2,
    }));
}

/** Thin sliver that marks a wall face when its overhang is 0mm. */
const FACE_THICKNESS = 0.4;
/** Minimum foot-ring slab height when the base is flat (no socket zone). */
const MIN_FOOT_HEIGHT = 0.6;

/**
 * Boxes to highlight in the 3D preview for the given overhang control. Wall
 * sides return a flush face sliver (always, so the wall is identifiable at 0mm)
 * plus a grown band extending outward by the side's overhang. `feet` returns
 * the bottom overhang ring affected by the feet toggle.
 */
export function computeOverhangHighlightBoxes(
  side: OverhangHighlightSide,
  { outerW, outerD, wallBottomZ, wallTopZ, overhang, edges }: OverhangHighlightInput
): HighlightBox[] {
  const halfW = outerW / 2;
  const halfD = outerD / 2;

  if (side === 'feet') {
    return footRingBoxes(halfW, halfD, wallBottomZ, overhang);
  }

  const wallH = wallTopZ - wallBottomZ;
  const midZ = (wallBottomZ + wallTopZ) / 2;
  const boxes: HighlightBox[] = [];
  const value = overhang[side];
  const alongY = side === 'left' || side === 'right';
  const outward = side === 'right' || side === 'back' ? 1 : -1;
  const runs = edges
    ? shapeRuns(side, edges)
    : [{ along: 0, length: alongY ? outerD : outerW, face: outward * (alongY ? halfW : halfD) }];
  const slab = ({ along, length }: WallRun, across: number, thickness: number): HighlightBox =>
    alongY
      ? { center: [across, along, midZ], size: [thickness, length, wallH] }
      : { center: [along, across, midZ], size: [length, thickness, wallH] };

  for (const run of runs) {
    boxes.push(slab(run, run.face, FACE_THICKNESS));
    if (value > 0) boxes.push(slab(run, run.face + (outward * value) / 2, value));
  }

  return boxes;
}

/**
 * Bottom overhang ring in the socket zone `[0, socketTopZ]`: per-side strips
 * span the nominal perpendicular extent and corner squares fill the gaps, so
 * adjacent overhangs never double-cover (translucent overlap would darken the
 * seam).
 */
function footRingBoxes(
  halfW: number,
  halfD: number,
  socketTopZ: number,
  overhang: OverhangHighlightInput['overhang']
): HighlightBox[] {
  const sizeZ = Math.max(socketTopZ, MIN_FOOT_HEIGHT);
  const z = sizeZ / 2;
  const { left, right, front, back } = overhang;
  const boxes: HighlightBox[] = [];

  if (right > 0) {
    boxes.push({ center: [halfW + right / 2, 0, z], size: [right, 2 * halfD, sizeZ] });
  }
  if (left > 0) {
    boxes.push({ center: [-halfW - left / 2, 0, z], size: [left, 2 * halfD, sizeZ] });
  }
  if (back > 0) {
    boxes.push({ center: [0, halfD + back / 2, z], size: [2 * halfW, back, sizeZ] });
  }
  if (front > 0) {
    boxes.push({ center: [0, -halfD - front / 2, z], size: [2 * halfW, front, sizeZ] });
  }

  if (right > 0 && back > 0) {
    boxes.push({ center: [halfW + right / 2, halfD + back / 2, z], size: [right, back, sizeZ] });
  }
  if (left > 0 && back > 0) {
    boxes.push({ center: [-halfW - left / 2, halfD + back / 2, z], size: [left, back, sizeZ] });
  }
  if (right > 0 && front > 0) {
    boxes.push({ center: [halfW + right / 2, -halfD - front / 2, z], size: [right, front, sizeZ] });
  }
  if (left > 0 && front > 0) {
    boxes.push({ center: [-halfW - left / 2, -halfD - front / 2, z], size: [left, front, sizeZ] });
  }

  return boxes;
}
