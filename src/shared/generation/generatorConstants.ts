/**
 * Gridfinity specification constants used across generator modules.
 *
 * All values are in millimeters unless otherwise noted.
 * Sources: Gridfinity spec v5, measured from reference models.
 */

import { GRIDFINITY, DESIGNER_CONSTRAINTS } from '@/shared/constants/bin';
import { OVER_TILE_MIN_MARGIN_MM } from '@/core/baseplateDefaults';
import { MAX_PLATE_THICKNESS_MM } from '@/shared/types/bin';
import { clamp } from '@/shared/utils/math';
import { MAGNET_FLOOR, MAGNET_HOLE_OFFSET_MM } from '@/shared/printSettings/gridfinityGeometry';

export { MAGNET_FLOOR };
export {
  LOW_PROFILE_BAND_CUT_MM,
  socketHeightMm,
  plateProfileHeightMm,
  lidStackGridHeightMm,
} from '@/shared/printSettings/gridfinityGeometry';
export { baseplateFloorDepth } from '@/shared/printSettings/baseplateHeight';
export const SIZE = GRIDFINITY.GRID_SIZE;
export const HEIGHT_UNIT = GRIDFINITY.HEIGHT_UNIT;
export const CLEARANCE = GRIDFINITY.TOLERANCE;
/** Corner radius of the baseplate pocket. The bin's foot uses BOX_CORNER_RADIUS. */
export const CORNER_RADIUS = GRIDFINITY.BASEPLATE_CORNER_RADIUS;
export const BOX_CORNER_RADIUS = GRIDFINITY.BOX_CORNER_RADIUS;
export const SOCKET_HEIGHT = GRIDFINITY.SOCKET_HEIGHT;
/**
 * Shortest wall a socketed body is built with — the same floor `minHeightUnits`
 * holds the UI and the server mirror to, so a payload that slips past them
 * degrades to this rather than to a degenerate (or inverted) extrude.
 */
export const MIN_BODY_WALL_MM = DESIGNER_CONSTRAINTS.MIN_BODY_WALL_MM;
export const SOCKET_SMALL_TAPER = GRIDFINITY.SOCKET_SMALL_TAPER;
export const SOCKET_BIG_TAPER = GRIDFINITY.SOCKET_BIG_TAPER;
export const SOCKET_TAPER_WIDTH = SOCKET_SMALL_TAPER + SOCKET_BIG_TAPER;
export const PLATE_PROFILE_HEIGHT = GRIDFINITY.BASEPLATE_HEIGHT;
export const PLATE_SMALL_TAPER = GRIDFINITY.BASEPLATE_SMALL_TAPER;
export const PLATE_BIG_TAPER = GRIDFINITY.BASEPLATE_BIG_TAPER;
export const PLATE_TAPER_WIDTH = PLATE_SMALL_TAPER + PLATE_BIG_TAPER;
export const LIP_SMALL_TAPER = GRIDFINITY.LIP_SMALL_TAPER; // 0.7mm bottom chamfer
export const LIP_VERTICAL_PART = GRIDFINITY.LIP_VERTICAL_PART; // 1.8mm vertical
export const LIP_BIG_TAPER = GRIDFINITY.LIP_BIG_TAPER; // 1.9mm top chamfer
export const LIP_HEIGHT = LIP_SMALL_TAPER + LIP_VERTICAL_PART + LIP_BIG_TAPER; // 4.4mm total
export const LIP_TAPER_WIDTH = LIP_SMALL_TAPER + LIP_BIG_TAPER; // 2.6mm horizontal inset
export const LIP_OVERLAP = GRIDFINITY.LIP_OVERLAP;
export const LIP_SUPPORT_DROP = GRIDFINITY.LIP_SUPPORT_DROP; // 1.2mm to the support's top

/**
 * How far below the lip's base plane its angled support reaches.
 *
 * The support is one 45° face, from the bottom of the throat (`LIP_TAPER_WIDTH`
 * in, `LIP_SUPPORT_DROP` down) running down and out until it meets the wall's
 * inner face. Stopped any higher, the jut's underside between the face and the
 * wall is a flat ledge over the cavity. A wall at least `LIP_SUPPORT_DROP`
 * thick takes the face at or above `LIP_TAPER_WIDTH` down, so the foot stays
 * there, buried in the wall.
 *
 * `wallUnderLipMm` bounds the reach: past the body's bottom the support lands
 * in the socket's taper and back-fills it. Held a `LIP_OVERLAP` above that
 * plane, the foot ends inside the floor slab, where the floor's own top face
 * already closes the chamfer.
 */
export function lipSupportDepthMm(wallThickness: number, wallUnderLipMm = Infinity): number {
  if (!Number.isFinite(wallThickness) || Number.isNaN(wallUnderLipMm)) return LIP_TAPER_WIDTH;
  const footInset = clamp(wallThickness, 0, LIP_SUPPORT_DROP);
  const toWall = LIP_SUPPORT_DROP + LIP_TAPER_WIDTH - footInset;
  return Math.max(LIP_TAPER_WIDTH, Math.min(toWall, wallUnderLipMm - LIP_OVERLAP));
}

/**
 * Inset from the outer face of the angled support's 45° face at `depth` below
 * the lip's base plane. The face passes through the throat's bottom corner,
 * `LIP_TAPER_WIDTH` in and `LIP_SUPPORT_DROP` down.
 */
export function supportFootInset(depth: number): number {
  return LIP_SUPPORT_DROP + LIP_TAPER_WIDTH - depth;
}

/**
 * Air left between a wall cutout's profile top and the highest material it
 * passes through.
 *
 * A cutout's `overshoot` is this plus whatever stands above the wall body, so
 * the rim ends up exactly this far below the profile's top edge whether or not
 * the bin has a stacking lip. The cutout's top round-over is built tangent to
 * that plane, which is why it is a shared constant rather than a `+ 2` restated
 * at each call site: get it wrong and the blend lands inside the lip or in
 * mid-air above it, and neither is visible to a bounding-box or watertight
 * assertion.
 */
export const CUT_RIM_CLEARANCE = 2;

/** Corner radius for baseplate outer perimeter (same as the pocket's) */
export const PLATE_CORNER_RADIUS = CORNER_RADIUS;

/**
 * Smallest printable clipped grid tile / edge foot (mm). Below this the tapered
 * socket profile's insets collapse, so a fractional remainder this narrow is
 * dropped (flat bottom) or falls back to solid padding. Aliases the shared
 * `OVER_TILE_MIN_MARGIN_MM` so the worker geometry and the baseplate UI's
 * per-side tiling feedback can't drift.
 */
export const MIN_PRINTABLE_TILE_MM = OVER_TILE_MIN_MARGIN_MM;

/** Z extension above/below to avoid coplanar boolean failures (mm). */
export const COPLANAR_MARGIN = 1;

/**
 * Tiny volumetric overlap between mating solids at a fuse/cut interface.
 * Defeats OCCT's coplanar-face handling, which otherwise produces
 * non-manifold topology that slicers repair as solid infill.
 * Used by slot cutters (slotBuilder) and dovetail tongues (baseplateGenerator).
 */
export const COPLANAR_OVERLAP = 0.01;

/** Distance from cell center to magnet position (Gridfinity spec, mm) */
export const HOLE_OFFSET = MAGNET_HOLE_OFFSET_MM;

/**
 * Inset at the baseplate pocket's floor, per side (2.85mm).
 *
 * Named apart from {@link FOOT_INSET_BOT} because the two are 0.1mm different
 * and interchangeable-looking: the pocket's bottom chamfer is shorter than the
 * foot's. Size a hole in a FOOT by this and it exits 0.1mm inside the tapered
 * flank the baseplate mates against, which no bounding-box or watertight check
 * can see.
 */
export const POCKET_INSET_BOT = PLATE_TAPER_WIDTH;

/** Inset at the bin foot's flat underside, per side (2.95mm). */
export const FOOT_INSET_BOT = SOCKET_TAPER_WIDTH;

/**
 * A tapered profile as `[depth below its own top face, inset per side]` pairs,
 * top-down.
 *
 * Both profiles below start at inset 0. The sweep rectangle each is paired with
 * already carries the clearance, so taking it out of the insets as well applies
 * it twice: the taper then starts below the top face instead of at it, and the
 * two profiles come out parallel rather than offset.
 */
export type TaperProfile = readonly (readonly [depth: number, inset: number])[];

/**
 * Bin base socket of a given total depth, swept around `cell - CLEARANCE` with
 * {@link BOX_CORNER_RADIUS} corners. Any depth short of {@link SOCKET_HEIGHT}
 * comes out of the vertical band only (see `LOW_PROFILE_BAND_CUT_MM`).
 */
export function footProfileFor(socketHeight: number): TaperProfile {
  return [
    [0, 0],
    [SOCKET_BIG_TAPER, SOCKET_BIG_TAPER],
    [SOCKET_BIG_TAPER + (socketHeight - SOCKET_SMALL_TAPER - SOCKET_BIG_TAPER), SOCKET_BIG_TAPER],
    [socketHeight, SOCKET_TAPER_WIDTH],
  ];
}

/**
 * Baseplate pocket of a given total depth, swept around the full cell with
 * {@link CORNER_RADIUS} corners — {@link footProfileFor} offset outward by
 * `CLEARANCE / 2` perpendicular. It bottoms out 0.1mm short of the foot, so a
 * seated bin lands on the pocket floor with its tapers clear rather than
 * wedging on them.
 */
export function pocketProfileFor(plateProfileHeight: number): TaperProfile {
  return [
    [0, 0],
    [PLATE_BIG_TAPER, PLATE_BIG_TAPER],
    [PLATE_BIG_TAPER + (plateProfileHeight - PLATE_SMALL_TAPER - PLATE_BIG_TAPER), PLATE_BIG_TAPER],
    [plateProfileHeight, PLATE_TAPER_WIDTH],
  ];
}

/**
 * How far a low-profile body's underside is lifted around its feet, so that a
 * standard baseplate's crests stay clear of it (mm).
 */
export const RIDGE_RELIEF_MM = CLEARANCE / 2 + (SOCKET_HEIGHT - PLATE_PROFILE_HEIGHT);

export const FOOT_PROFILE: TaperProfile = footProfileFor(SOCKET_HEIGHT);
export const POCKET_PROFILE: TaperProfile = pocketProfileFor(PLATE_PROFILE_HEIGHT);

/** Compute pocket corner radius for a given cell size (clamped to fit) */
export function pocketCornerRadius(cellW_mm: number, cellD_mm: number): number {
  const maxRadius = Math.min(cellW_mm, cellD_mm) / 2 - 0.1;
  return Math.min(CORNER_RADIUS, maxRadius);
}

/**
 * The bin foot's corner radius for a given cell size (clamped to fit).
 *
 * A quarter millimetre under {@link pocketCornerRadius} at the same nominal
 * cell, which is the only thing carrying the clearance around the corners: the
 * foot's cell is already CLEARANCE narrower, so both arcs share a centre and a
 * foot built at the pocket's radius would touch it along the whole arc.
 */
export function footCornerRadius(cellW_mm: number, cellD_mm: number): number {
  const maxRadius = Math.min(cellW_mm, cellD_mm) / 2 - 0.1;
  return Math.min(BOX_CORNER_RADIUS, maxRadius);
}

/**
 * Radius ceiling as a fraction of the shorter side. `drawRoundedRectangle`
 * sketches each corner arc tangent to the side before it, so at exactly half
 * the shorter side that side has no length left and brepjs raises
 * `Bug in Sketcher2d.tangentArc` instead of clamping. This leaves each straight
 * run a fifth of its side rather than a sliver.
 */
const MAX_SECTION_RADIUS_FRACTION = 0.4;

/** Minimum arc radius: the polygon builder emits a sharp corner below this. */
export const MIN_ARC_RADIUS = 0.05;

/**
 * Smallest corner radius a section may carry. Above `MIN_ARC_RADIUS`, so the
 * polygon builder rounds every section of a loft rather than squaring off the
 * small ones — mixing the two inside one loft gives its sections different
 * curve counts, which a ruled loft cannot bridge.
 */
const MIN_SECTION_RADIUS_MM = 0.1;

/**
 * Smallest side a section may shrink to, DERIVED so the cap above can never
 * push a radius below its own floor. Choosing the two independently is the bug
 * this module exists to prevent, one level up.
 */
const MIN_SECTION_MM = MIN_SECTION_RADIUS_MM / MAX_SECTION_RADIUS_FRACTION;

/**
 * Clamp a rounded rectangle's width, depth and corner radius together so it is
 * buildable at any size.
 *
 * Sections along a tapered loft derive their size and their radius from the
 * same inset but shrink at different rates, so flooring the three
 * independently lets the radius bottom out first and then outgrow the
 * rectangle it is rounding. Returning them as a set is what keeps them
 * consistent — the radius is capped against the size that survived ITS floor,
 * not the raw one.
 */
export function safeSectionRect(
  width: number,
  depth: number,
  radius: number
): { width: number; depth: number; radius: number } {
  const w = Math.max(width, MIN_SECTION_MM);
  const d = Math.max(depth, MIN_SECTION_MM);
  return {
    width: w,
    depth: d,
    radius: capSectionRadius(w, d, Math.max(radius, MIN_SECTION_RADIUS_MM)),
  };
}

/**
 * The cap alone, for a footprint that is extruded rather than lofted — there a
 * squared corner is a legitimate result, so the radius keeps whatever floor its
 * caller chose instead of picking up {@link safeSectionRect}'s.
 */
export function capSectionRadius(width: number, depth: number, radius: number): number {
  return Math.min(radius, MAX_SECTION_RADIUS_FRACTION * Math.min(width, depth));
}

/**
 * Resolve per-corner radii from params, applying defaults and clamping.
 * Priority: cornerRadii > cornerRadius > PLATE_CORNER_RADIUS (spec default).
 */
export function resolveCornerRadii(
  params: {
    cornerRadius?: number;
    cornerRadii?: { tl: number; tr: number; bl: number; br: number };
  },
  maxRadius: number
): { tl: number; tr: number; bl: number; br: number } {
  const defaultR = params.cornerRadius ?? PLATE_CORNER_RADIUS;
  const radii = params.cornerRadii ?? { tl: defaultR, tr: defaultR, bl: defaultR, br: defaultR };
  return {
    tl: clamp(radii.tl, 0, maxRadius),
    tr: clamp(radii.tr, 0, maxRadius),
    bl: clamp(radii.bl, 0, maxRadius),
    br: clamp(radii.br, 0, maxRadius),
  };
}

// Dovetail connector geometry is shared with the baseplate feature (which can't
// import worker constants across the module boundary), so it lives in shared/.
export {
  TONGUE_PROTRUSION,
  TONGUE_BASE_HALF,
  TONGUE_TIP_HALF,
  PUZZLE_NECK_HALF,
  PUZZLE_NECK_PROTRUSION,
  PUZZLE_HEAD_HALF,
  PUZZLE_PROTRUSION,
  PUZZLE_ARMPIT_FILLET,
  PUZZLE_HEAD_FILLET,
  TONGUE_CLEARANCE,
  DOVETAIL_KEY_CLEARANCE,
  SNAP_CLIP,
  SNAP_CLIP_CLEARANCE,
  snapClipLevels,
  effectiveClearance,
} from '@/shared/constants/connectors';
export type { SnapClipLevels } from '@/shared/constants/connectors';

export const NUB_DIAMETER = 1.5;
export const NUB_DEPTH = 0.8;
const HOLE_CLEARANCE = 0.1;
export const HOLE_DIAMETER = NUB_DIAMETER + 2 * HOLE_CLEARANCE;
export const HOLE_DEPTH = NUB_DEPTH + HOLE_CLEARANCE;
export const NUB_CIRCLE_SEGMENTS = 12;

/**
 * How far a wall thicker than the lip steps down inside it, so that the foot of
 * the bin above lands on the lip and not on the wall. `roomMm` is the open wall
 * under the lip: the step stops at the floor, or at the top of a solid fill.
 */
export function lipSeatDropMm(wallThickness: number, roomMm: number): number {
  if (wallThickness <= MAX_PLATE_THICKNESS_MM) return 0;
  return Math.max(0, Math.min(LIP_SMALL_TAPER, roomMm));
}
