/**
 * The frame split connectors are placed in: the cut faces a piece carries and
 * the bin geometry around them, plus the tolerances every connector builds to.
 */

import type { Shape3D } from 'brepjs';
import type { ResolvedTaper } from './overhang';
import type { WallCutoutReach } from './wallCutoutBuilder';

/** Overlap into the piece body so booleans have shared volume (mm). */
export const OVERLAP = 1.0;

/** Minimum printable feature width for horizontal features (mm, ~2× nozzle). */
export const MIN_FEATURE_WIDTH = 0.7;

/** Minimum feature height (mm) for reliable OCCT boolean operations. */
export const MIN_FEATURE_HEIGHT = 0.5;

/** Tolerance for floating-point mm comparisons. */
export const EPSILON = 1e-9;

export interface CutFace {
  readonly axis: 'x' | 'y';
  readonly position: number;
  readonly isMale: boolean;
  /**
   * Perpendicular coordinates of the bin's two exterior walls this cut crosses.
   * These are the *actual* body edges, which an overhang pushes outward and can
   * make asymmetric (left ≠ right) — not the nominal ±footprint/2. Connector
   * placement keys off these so overhung walls are detected and the connector
   * lands on the true outer face.
   */
  readonly binEdgeMin: number;
  readonly binEdgeMax: number;
  readonly pieceEdgeLength: number;
  readonly pieceCenterOffset: number;
  readonly perpendicularCuts: readonly number[];
  /**
   * The cut plane that both mates share. A piece's `position` stands back from
   * it by half the seam gap, so a choice that both mates must make alike reads
   * this. Absent where `position` is the plane.
   */
  readonly plane?: number;
}

export interface BinGeometryContext {
  readonly floorZ: number;
  readonly wallTopZ: number;
  readonly wallThickness: number;
  readonly floorThickness: number;
  /**
   * Nozzle diameter (mm) the pieces print with. Drives feature/clearance scaling
   * so connectors stay printable on wider nozzles. Defaults to the 0.4mm baseline
   * when omitted, leaving geometry identical to pre-nozzle-aware behavior.
   */
  readonly nozzleSizeMm?: number;
  /**
   * Outer-wall taper of the body being split. Below its band a tapered wall
   * stands inboard of the rim edge the cut faces report, so connectors on it
   * are placed off the wall's face at each height, not off that edge.
   */
  readonly taper?: ResolvedTaper | null;
  /**
   * The whole bin before the split. A floor scarf keeps only its part over
   * this body's floor, so a pocket that opens a seam's floor stays open.
   */
  readonly body?: Shape3D;
  /**
   * The box around each wall cutout, in the frame the pieces are cut in. A
   * wall connector stops at the floor of an opening over its seam, or it
   * stands up through the opening.
   */
  readonly openings?: readonly WallCutoutReach[];
}
