/**
 * Sliding-lid geometry: the channel fused to the bin, the plate that runs in
 * it, and the envelope neither may share with anything else.
 *
 * Lives in `shared` for the reason `labelTabPlan` and `dividerRailPlan` do:
 * five layers consume it and two of them cannot import brepjs. The worker
 * builds the channel and the plate from one call here, so the two cannot
 * disagree about where the bearing surfaces are; `checkLidCompatibility`
 * blocks a design the resolver rejects and reports what the travel envelope
 * will trim; the cutout window measures the plate's own footprint; and the
 * preview slides the plate along the axis the plan names.
 *
 * ── THE JOINT ────────────────────────────────────────────────────────────
 *
 * A half-dovetail, and every face of it is chosen so neither part needs
 * support. Section at one channel wall, `u` measured inboard from that wall's
 * inner face and `z` from the plate's top plane:
 *
 *        u=0                          u grows inboard →
 *     wall │
 *          │████████████            retainer
 *          │████████╱               underside RISES inboard at 45°
 *          │█████╱
 *          │══╱═══════════════      ← plate's chamfered top edge, parallel,
 *          │ ╱                        one clearance below
 *          │▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓      ← plate
 *          │────────────────────    ← shelf top: FLAT, the bearing face
 *          │╲
 *          │  ╲                     45° gusset back to the wall
 *          │    ╲
 *
 * Three consequences, and the reason this is not the square rebate the
 * OpenSCAD design it was modelled on uses:
 *
 * 1. NOTHING OVERHANGS. The retainer's underside rises as it reaches inboard,
 *    so its first layer sits ON the wall and each one after grows 45° off the
 *    last. Slope it the other way — the intuitive dovetail direction, narrowing
 *    toward the channel's mouth — and the retainer's first material is a line
 *    floating over the channel. The shelf's gusset is the same argument
 *    upside-down. A square channel needs support on both faces.
 * 2. IT STILL HOLDS. Two parallel planes a clearance apart block motion normal
 *    to them, so lifting the plate closes the gap and stops. The plate can
 *    shift sideways by the slop it is given and gain height on one edge, but
 *    the engagement is `wedge` and the slop is `2 * clearance`, so it stays
 *    captive with an order of magnitude to spare.
 * 3. THE WEDGE EATS SLOP. A square channel is either loose or tight; this one
 *    is loose until something lifts it and then it is not.
 *
 * The plate prints flat on the bed, which puts the chamfer on a TOP edge — no
 * overhang at all — and puts its thickness on the Z axis, the one an FDM
 * printer holds best. That matters here more than it does for a cap: the fit
 * this joint has to hit is a sliding one.
 *
 * ── THE FRAME ────────────────────────────────────────────────────────────
 *
 * Everything below is CANONICAL: the plate travels along X and withdraws
 * toward +X, the channel walls are the ±Y ones, and `z = 0` is the plate's top
 * plane. {@link SlideLidGeometry.rotationDeg} maps that onto the wall the user
 * actually chose. One section-building code path, one rotation, and no chance
 * of an axis being handled backwards in three places out of four — which is
 * also why the builder can stay on the `sketchOnPlane('YZ', …)` idiom
 * CLAUDE.md gotcha #12 recommends.
 *
 * Origin is the CAVITY's centre, not the bin's: the channel hangs off the
 * cavity walls, and under asymmetric overhang the two are not the same point.
 * The builder translates by `innerOffsetX/Y` after rotating.
 */

import { GRIDFINITY_SPEC } from '@/shared/printSettings/gridfinityGeometry';
import { LID_SLIDE_PLATE_MIN_MM } from '@/features/bin-designer/types/lid';
import { catchSection } from './slideLidCatch';
import type { LipTipStyle } from '@/features/bin-designer/types/base';
import type { LidRailSide, LidSlideConfig, LidSlidePull } from '@/shared/types/bin';

const LIP_TAPER_WIDTH = GRIDFINITY_SPEC.LIP_SMALL_TAPER + GRIDFINITY_SPEC.LIP_BIG_TAPER;

/**
 * Bearing overlap (mm) the plate gets on each shelf, past the clearance.
 *
 * The load path: everything the plate carries, plus whatever is pressed onto
 * it, arrives here. 2mm is five extrusions at a 0.4mm nozzle and costs the
 * opening `2 * (clearance + 2)` across the span — under half what a click
 * lid's rail band already takes out of the same walls, so a design that
 * tolerated a click lid tolerates this.
 */
export const SLIDE_BEARING_MM = 2;

/** Shelf thickness (mm) at its free tip, before the 45° gusset thickens it. */
export const SLIDE_SHELF_TIP_MM = 0.8;

/** Retainer thickness (mm) at its inboard tip, so the wedge is not a knife. */
export const SLIDE_ROOF_TIP_MM = 0.8;

/**
 * Nominal 45° engagement (mm) — the rise of the retaining wedge, which equals
 * its run.
 *
 * How far the plate may lift before its chamfer meets the retainer. 1mm is
 * five layers at 0.2 and roughly four times the lateral slop the plate is
 * given, which is the ratio that decides whether it can be worked out of the
 * channel by rocking.
 */
export const SLIDE_WEDGE_MM = 1;

/**
 * Material (mm) kept at the plate's outer edge once the wedge is chamfered off
 * it.
 *
 * Without this the chamfer runs the full plate thickness and the running edge
 * is a knife: it prints as a ragged line, it is the first thing to peel, and it
 * is the exact edge the joint bears on when the plate is lifted.
 */
export const SLIDE_PLATE_EDGE_MIN_MM = 0.6;

/**
 * Thinnest wall (mm) the channel is laid against.
 *
 * The plate's running edges are straight, so as it slides out its full width
 * passes the cavity's entry corner arcs, and the mouth relief opens them to
 * the channel's face. The body's outer corner radius does not move, so on a
 * thinner wall the face reaches past the outer arc and that cut breaks through
 * the corner: at 0.4mm the plate is ~1.4mm wider than the bin's own outline
 * there. A thinner wall is lined out to this face over the joint's band
 * instead. The same margin keeps the bars' outer corner (`cornerR·√2` from
 * the arc centre) inside the outer radius (`cornerR + wall`).
 */
export const SLIDE_MIN_CHANNEL_WALL_MM = 1.2;

/** Smallest plate span (mm) across the travel axis worth generating. */
const MIN_PLATE_SPAN_MM = 10;

/** Smallest plate length (mm) along the travel axis worth generating. */
const MIN_PLATE_LENGTH_MM = 10;

/**
 * Clearance (mm) between the plate's swept volume and anything the bin keeps.
 *
 * Same stack and the same dominant term as {@link LID_KEEPOUT_CLEARANCE} in
 * `lidKeepout` — warp across a long part, not the nominal fit. Stated here
 * rather than imported because that constant is sized for a rail hooking a lip
 * and this one for a plate sweeping an opening; they agree today by argument,
 * not by derivation, and tying them together would make a future change to one
 * silently move the other.
 */
export const SLIDE_KEEPOUT_CLEARANCE_MM = 1;

/**
 * The detent: a ramped bump on each shelf and a matching pocket in the plate's
 * underside that it drops into when the lid is shut.
 *
 * A bump alone does not work, and the reason is worth stating because the
 * obvious arrangement is the one that fails. A shut plate covers the whole
 * channel, so its only free boundary is the leading edge — and that edge moves
 * AWAY from anything behind it as the lid opens. A ramp there is never climbed
 * in either direction; it is simply a bump the plate stops short of. Measured:
 * zero shared volume at every position on the travel.
 *
 * So the pair is the feature. The plate rides over the bump for the last few
 * millimetres of closing and drops into its pocket at the end, and opening has
 * to lift it back out — a definite click, and a definite closed position.
 *
 * The rise is held UNDER the vertical clearance so the ride-over costs no
 * flex: the plate simply floats within the slop it already has, instead of
 * jamming against the retainer for the last stretch of every close.
 */
const DETENT_RISE_FRACTION_OF_CLEARANCE = 0.6;
const DETENT_MAX_RISE_MM = 0.4;
/**
 * How far inboard of the plate's leading edge the bump sits (mm).
 *
 * Far enough that the pocket has plate on both sides of it — a pocket opening
 * onto the leading edge would be a notch, and the plate would slide straight
 * out of it.
 */
const DETENT_POCKET_INSET_MM = 4;
/** Extra depth and width (mm) the pocket has over the bump, so it seats. */
const DETENT_POCKET_SLACK_MM = 0.15;

/**
 * Free span (mm) past which a plate is reported as liable to bow.
 *
 * A 1.6mm plate spanning three grid units is already 120mm of unsupported PLA
 * held on two edges. The number is a threshold for a warning, never a clamp:
 * the panel names the thickness that would carry the span and leaves the trade
 * to the user, the way the grip-relief depth clamp reports itself.
 */
export const SLIDE_SAG_SPAN_MM = 90;

/**
 * Two perimeters at a 0.4mm nozzle. A finger catch cannot be made thicker than
 * the entry wall, so below this the panel says so instead of printing lace.
 */
export const SLIDE_CATCH_MIN_DEPTH_MM = 0.8;

/** How far (mm) the inner fingernail groove's vertical face sits in from the plate's outer edge. */
export const SLIDE_GROOVE_OFFSET_MM = 20;

/**
 * Deepest (mm) a fingernail groove cuts, and the fraction of the plate it may
 * take: enough for a nail to catch on, while leaving most of the section under
 * it on a minimum-thickness plate.
 */
const GROOVE_MAX_DEPTH_MM = 0.8;
const GROOVE_MAX_DEPTH_FRACTION = 0.4;

/** Plate thickness (mm) recommended for a given free span. */
export function slideSagSafeThicknessMm(spanMm: number): number {
  // Bending stiffness goes as thickness cubed, so the span it carries goes as
  // thickness to the 1.5. Inverting that against the 1.6mm plate the threshold
  // was set for, then rounding up to a whole layer at 0.2mm.
  const ratio = Math.max(spanMm / SLIDE_SAG_SPAN_MM, 1);
  const raw = LID_SLIDE_PLATE_MIN_MM * Math.pow(ratio, 2 / 3);
  return Math.ceil(raw / 0.2) * 0.2;
}

/** Why no sliding-lid geometry was produced. `null` when the resolve succeeded. */
export type SlideLidRejection =
  /** The design's lid is not a sliding one. */
  | 'not-slide'
  /** A solid bin filled to its rim has no cavity for the plate to cover. */
  | 'no-cavity'
  /** A base-only tile has no cavity either, and no walls to carry a channel. */
  | 'no-walls'
  /** Slotted bins cut divider slots into the very walls the channel runs along. */
  | 'slot-conflict'
  /** Custom shapes: a channel has no polygon-edge mapping yet. */
  | 'unsupported-shape'
  /** The interior is not deep enough to hold the channel and leave usable space. */
  | 'bin-too-shallow'
  /** The plate would be narrower than {@link MIN_PLATE_SPAN_MM}. */
  | 'bin-too-narrow'
  /** The plate would be shorter than {@link MIN_PLATE_LENGTH_MM}. */
  | 'bin-too-short'
  /** The plate is too thin to carry the wedge and keep a real outer edge. */
  | 'plate-too-thin';

/** One channel bar: a YZ cross-section swept along canonical X. */
export interface SlideLidBar {
  readonly xMin: number;
  readonly xMax: number;
  /** Closed polygon of [y, z] points, canonical frame. */
  readonly section: readonly (readonly [number, number])[];
  /** Which channel wall this bar belongs to, for tagging and for tests. */
  readonly wall: 'yMin' | 'yMax';
  readonly kind: 'shelf' | 'retainer';
}

/**
 * The cut that carries one channel wall's profile THROUGH the cavity's entry
 * corner arc. A YZ cross-section swept along canonical X, exactly as a bar is.
 * See {@link SlideLidGeometry.mouthReliefs}.
 */
export interface SlideLidMouthRelief {
  readonly xMin: number;
  readonly xMax: number;
  /** Closed polygon of [y, z] points, canonical frame. */
  readonly section: readonly (readonly [number, number])[];
  readonly wall: 'yMin' | 'yMax';
}

/** The ramped bump that holds the plate closed, on one shelf. */
export interface SlideLidDetent {
  /** Canonical X of the ramp's peak. */
  readonly peakX: number;
  /** 45° run each side of the peak. */
  readonly runMm: number;
  /** Height above the shelf's top face. */
  readonly riseMm: number;
  readonly yMin: number;
  readonly yMax: number;
  /** Shelf top plane the bump stands on, canonical z. */
  readonly baseZ: number;
}

/** An axis-aligned box in the canonical frame. */
export interface SlideLidBox {
  readonly xMin: number;
  readonly xMax: number;
  readonly yMin: number;
  readonly yMax: number;
  readonly zMin: number;
  readonly zMax: number;
}

/** The plate's own section, for the builder and for the seating tests. */
export interface SlideLidPlate {
  /** Full width across the travel axis (canonical Y). */
  readonly spanMm: number;
  /** Full length along the travel axis (canonical X). */
  readonly lengthMm: number;
  readonly thicknessMm: number;
  /** 45° chamfer run and rise on each running edge. */
  readonly wedgeMm: number;
  /** Radius on the two LEADING corners, so the plate nests into the cavity. */
  readonly cornerRadiusMm: number;
  /** Canonical X of the leading (closed-end) edge. */
  readonly leadingX: number;
  /** Canonical X of the trailing edge — the bin's outer face at the entry. */
  readonly trailingX: number;
  /** Pull treatment on the trailing edge. */
  readonly pull: LidSlidePull;
  /** Span (mm) of the pull feature across the trailing edge. */
  readonly pullSpanMm: number;
  /**
   * How far the pull cuts in, or stands out — for a catch, how far it rises
   * above the plate; for a groove, how far in from the trailing edge it sits.
   */
  readonly pullReachMm: number;
  /**
   * Thickness (mm) of a catch along the travel axis, measured inward from the
   * trailing edge; for a groove, how deep it cuts into the top face. Zero for
   * every other pull.
   */
  readonly pullDepthMm: number;
  /**
   * A finger catch's solid, as an XZ section in the plate's canonical frame
   * swept across {@link pullSpanMm}. Null for every other pull.
   *
   * On a lipped bin the catch is the stacking lip itself: a bar the entry wall's
   * thickness up to the lip's base, and above the retainers the lip's own
   * section, inward jut and both tapers included, so a shut lid completes the
   * rim and a bin stacked on it seats as it would on any other wall.
   */
  readonly catchSection: readonly (readonly [number, number])[] | null;
  /**
   * The detent pockets cut into the plate's underside, one per shelf, that the
   * bumps drop into when the lid is shut. Empty when the design has no detent.
   *
   * Carried on the PLATE rather than derived beside the bumps so the two can
   * only ever be built from one set of numbers: a pocket that missed its bump
   * by a millimetre would leave a lid that shuts, does not click, and shows
   * nothing wrong in either solid.
   */
  readonly detentPockets: readonly SlideLidDetentPocket[];
}

/** A pocket in the plate's underside, in the plate's own canonical frame. */
export interface SlideLidDetentPocket {
  readonly centerX: number;
  readonly yMin: number;
  readonly yMax: number;
  /** Full length along X, ramps included. */
  readonly lengthMm: number;
  readonly depthMm: number;
}

/** A rounded-rectangle footprint in the canonical frame, centred on the cavity. */
export interface SlideLidFootprint {
  readonly lengthMm: number;
  readonly spanMm: number;
  readonly cornerRadiusMm: number;
}

/**
 * The ring lining a thin wall out to {@link SLIDE_MIN_CHANNEL_WALL_MM} over the
 * band the joint occupies.
 *
 * Both faces are insets of the body's outer footprint, a rounded rectangle in
 * the canonical frame centred on the cavity.
 */
export interface SlideLidWallLining {
  readonly bodyLengthMm: number;
  readonly bodySpanMm: number;
  readonly bodyCornerRadiusMm: number;
  /** Inset of the channel's face from the body's outer face. */
  readonly channelInsetMm: number;
  /** Inset of the real cavity face — the wall thickness. */
  readonly cavityInsetMm: number;
  /**
   * Band bottom, where the lining reaches the channel face. It chamfers 45°
   * back to the wall below, so it never overhangs.
   */
  readonly zMin: number;
  readonly zMax: number;
  /**
   * Where the lining is cut back over its whole band, so it does not fill in a
   * wall opening. See `withLiningOpenings`.
   */
  readonly openings: readonly SlideLidLiningOpening[];
}

/** An XY box in the canonical frame, cut through the lining's whole height. */
export interface SlideLidLiningOpening {
  readonly xMin: number;
  readonly xMax: number;
  readonly yMin: number;
  readonly yMax: number;
}

export interface SlideLidGeometry {
  /** Z rotation mapping the canonical (+X entry) plan onto the chosen wall. */
  readonly rotationDeg: number;
  readonly entrySide: LidRailSide;
  /** Bars fused onto the bin. */
  readonly bars: readonly SlideLidBar[];
  /**
   * The bars carried on through the entry wall to its outer face, so the
   * channel's profile finishes flush with the bin instead of set back in the
   * window. Clipped to {@link bodyFootprint} so they follow the rounded corners.
   *
   * Empty for a finger catch: it fills that stretch of wall across the plate's
   * full width, and would run into them.
   */
  readonly entryBars: readonly SlideLidBar[];
  /** The body's outer footprint in the canonical frame, centred on the cavity. */
  readonly bodyFootprint: SlideLidFootprint;
  /** Detent bumps, empty when the design turned them off. */
  readonly detents: readonly SlideLidDetent[];
  /** Window cut through the entry wall, in canonical coords. */
  readonly entryNotch: SlideLidBox;
  /**
   * For a finger catch on a lipped bin, the cut taking the entry wall's lip
   * away to its full depth, cut AFTER the bars fuse.
   *
   * The notch stops at the cavity face, and the lip juts past it: left there,
   * the jut is a strip hanging from the corners that thins to nothing as the
   * wall thickens. The catch carries that jut instead. Cut after the fuse and
   * down past the retainers, so they end flush with the cut lip and clear the
   * catch's 45° support, which lands below their top on a thin wall.
   */
  readonly lipNotch: SlideLidBox | null;
  /**
   * Whether the entry notch runs up through the rim and the stacking lip.
   *
   * True for a finger catch, which IS the rim section the notch removes carried
   * on the plate, and on a lipless bin, which has no lip to keep. Otherwise the
   * wall and lip stand over the opening as a lintel, so the bin keeps a
   * stacking lip on all four walls.
   */
  readonly entryBreaksRim: boolean;
  /** Null unless the wall is thinner than {@link SLIDE_MIN_CHANNEL_WALL_MM}. */
  readonly wallLining: SlideLidWallLining | null;
  /**
   * The channel's own profile, carried through the cavity's two ENTRY corner
   * arcs — without it the plate cannot be inserted at all.
   *
   * The cavity is a ROUNDED rectangle, so each corner arc is tangent to the
   * entry wall's inner face: at that face the cavity is only
   * `2·(halfSpan − cornerR)` wide, against a plate of `2·(halfSpan − c)` whose
   * running edges are straight for its whole length. The plate meets those two
   * arcs `cornerR − c` deep — 2.3mm per side at the default wall — and stops.
   * Notching the wall does not help: the obstruction sits INSIDE the cavity,
   * behind the wall plane, which is why every measurement taken within the
   * wall reads the opening as fully clear.
   *
   * The cutter is the channel's section rather than a box, and that is what
   * makes it safe. It reaches exactly as high as the retainer's own top — the
   * travel envelope's ceiling — so the arc above it, the corner, and the
   * stacking lip are all untouched, and the arc simply rests on the retainer
   * that goes back in underneath it. A box instead takes one of two wrong
   * shapes: stop it at the plate and the arc is left standing on a flat ledge
   * the printer has to bridge; run it full height and the corner goes with the
   * arc, because the body's OUTER radius does not move and a squared inner
   * face leaves the wall tapering to 0.2mm.
   *
   * Cut BEFORE the bars fuse. Cut after, it would take the shelf and retainer
   * with the arc they run into.
   */
  readonly mouthReliefs: readonly SlideLidMouthRelief[];
  /**
   * The volume the plate sweeps, plus clearance — what `relieveInterior` cuts
   * out of the cavity, and what a compatibility check measures features
   * against. Its top is the retainer's top plane, deliberately NOT the wall
   * top: on the recessed placement everything above that belongs to the
   * stacking lip, and a cutter reaching into the lip's angled support would
   * back-fill the taper a foot has to seat in (CLAUDE.md gotcha #10).
   */
  readonly travelEnvelope: SlideLidBox;
  readonly plate: SlideLidPlate;
  /**
   * How far below the bin's WALL TOP the plate's top plane sits. Everything
   * else in this plan is stated against that plane, so a collar
   * (`extraWallHeightMm`) carries the whole joint up for free — the same
   * reason `lidKeepoutRing` measures from the wall top.
   */
  readonly plateTopBelowWallTopMm: number;
  /** Distance from closed to fully withdrawn, for the preview's slider. */
  readonly travelMm: number;
  /** Unsupported span the plate bridges, for the sag warning. */
  readonly freeSpanMm: number;
  /** Per-side clearance actually used, after clamping. */
  readonly clearanceMm: number;
}

export interface SlideLidPlan {
  readonly geometry: SlideLidGeometry | null;
  readonly rejection: SlideLidRejection | null;
}

export interface SlideLidPlanInput {
  readonly slide: LidSlideConfig;
  /** Resolved plate thickness — `resolveLidPlateThickness`, already floored. */
  readonly plateThicknessMm: number;
  readonly innerW: number;
  readonly innerD: number;
  readonly wallThickness: number;
  /** Thickness (mm) of the entry wall, which overhang can make uneven. */
  readonly entryWallThicknessMm: number;
  /**
   * Cavity floor to wall top (mm) — the budget the joint has to fit inside. On
   * a solid bin the floor is the fill's top face.
   *
   * Stated as `wallHeight - wallThickness` so both sides of the worker boundary
   * can compute it from fields they already hold, rather than one of them
   * reaching for a differently-defined `interiorHeight`.
   */
  readonly cavityDepthMm: number;
  readonly hasLip: boolean;
  readonly isPolygon: boolean;
  readonly isSolid: boolean;
  readonly isSlotted: boolean;
  readonly isTile: boolean;
  /** The bin's lip peak finish, which a finger catch's lip copies. Sharp when absent. */
  readonly lipTip?: LipTipStyle;
}

const NO_GEOMETRY = (rejection: SlideLidRejection): SlideLidPlan => ({
  geometry: null,
  rejection,
});

/**
 * The bin measurements a plan needs, in the shape both threads can supply.
 *
 * The worker fills it from `dimensions`, the panel from `binDimensions` plus
 * the overhang expansion. Declared here so the ONE place that turns bin
 * measurements into plan input is shared: deriving the entry wall's thickness
 * twice is exactly how a plate ends up a millimetre proud of the face it is
 * supposed to finish flush with.
 */
export interface SlideLidBinDims {
  /** Outer body extents, overhang folded in. */
  readonly outerW: number;
  readonly outerD: number;
  /** Cavity extents, overhang folded in. */
  readonly innerW: number;
  readonly innerD: number;
  /**
   * Cavity centre relative to the bin origin. Zero without asymmetric overhang.
   *
   * The BODY is off-centre by exactly this much too, since overhang moves both
   * together — which is why {@link slideWallThicknessMm} must not subtract it.
   * It is here for placement: the builder translates the channel by it after
   * rotating, so the joint follows the cavity rather than the bin's origin.
   */
  readonly innerOffsetX: number;
  readonly innerOffsetY: number;
  /** Floor bottom to wall top. */
  readonly wallHeight: number;
  readonly hasLip: boolean;
  /**
   * How far a solid bin's fill sits below the wall top (`cutoutConfig.topOffset`),
   * or null for a hollow bin. The recess above the fill is a solid bin's only cavity.
   */
  readonly solidRecessMm: number | null;
  readonly isSlotted: boolean;
  readonly isTile: boolean;
  readonly lipTip?: LipTipStyle;
}

/**
 * Thickness (mm) of one wall: half the difference between the body and the
 * cavity on that wall's axis.
 *
 * `innerOffset` must NOT enter this. Overhang moves the BODY and the cavity
 * together — the shell "expands in lockstep", as `deriveDimensions` puts it —
 * and both extents here already have the expansion folded in, so the offset is
 * common to the two and cancels.
 *
 * So the walls are even, and the per-side signature is kept for the callers
 * rather than for the arithmetic: it says which wall is being asked about at
 * every call site, and it is the seam a future asymmetric body would reopen.
 */
export function slideWallThicknessMm(side: LidRailSide, dims: SlideLidBinDims): number {
  switch (side) {
    case 'right':
    case 'left':
      return (dims.outerW - dims.innerW) / 2;
    case 'back':
    case 'front':
      return (dims.outerD - dims.innerD) / 2;
  }
}

/** Plan input from a lid config plus resolved bin measurements. */
export function slideLidPlanInput(
  slide: LidSlideConfig,
  plateThicknessMm: number,
  wallThickness: number,
  isPolygon: boolean,
  dims: SlideLidBinDims
): SlideLidPlanInput {
  const hollowDepth = dims.wallHeight - wallThickness;
  return {
    slide,
    plateThicknessMm,
    innerW: dims.innerW,
    innerD: dims.innerD,
    wallThickness,
    entryWallThicknessMm: slideWallThicknessMm(slide.entrySide, dims),
    // An offset that outlived a shorter bin can reach past the floor, where the
    // shell drops the fill and the floor is the cavity's bottom again.
    cavityDepthMm:
      dims.solidRecessMm === null ? hollowDepth : Math.min(dims.solidRecessMm, hollowDepth),
    hasLip: dims.hasLip,
    isPolygon,
    isSolid: dims.solidRecessMm !== null,
    isSlotted: dims.isSlotted,
    isTile: dims.isTile,
    lipTip: dims.lipTip,
  };
}

/**
 * Z rotation carrying the canonical +X entry onto each wall.
 *
 * Read straight off the outward normals the rest of the lid code uses
 * (`gripPlacements`): back is +Y, front is −Y, right is +X, left is −X.
 */
const ENTRY_ROTATION_DEG: Record<LidRailSide, number> = {
  right: 0,
  back: 90,
  left: 180,
  front: -90,
};

/** True when the entry wall is a ±X one, so the plate travels along X. */
export function slideTravelsAlongX(entrySide: LidRailSide): boolean {
  return entrySide === 'left' || entrySide === 'right';
}

export interface SlideLidSize {
  readonly widthMm: number;
  readonly depthMm: number;
  readonly heightMm: number;
}

/**
 * Outer size of the plate with its pull. A catch is measured on its section, as
 * `pullReachMm` is the sharp peak, which a lip finish cuts back.
 */
export function slideLidSize({
  entrySide,
  plate,
}: Pick<SlideLidGeometry, 'entrySide' | 'plate'>): SlideLidSize {
  const lengthMm = plate.lengthMm + (plate.pull === 'tab' ? plate.pullReachMm : 0);
  const alongX = slideTravelsAlongX(entrySide);
  return {
    widthMm: alongX ? lengthMm : plate.spanMm,
    depthMm: alongX ? plate.spanMm : lengthMm,
    heightMm: plate.thicknessMm + Math.max(0, ...(plate.catchSection ?? []).map(([, z]) => z)),
  };
}

/**
 * How far below the wall top the plate's top plane sits.
 *
 * `flush` parks the retainer's top face at the rim, which is the deepest
 * cavity a sliding lid can leave and the reason the placement exists. It has
 * no room for a stacking lip, which `checkLidCompatibility` reports as a
 * blocker rather than forcing — turning the lip off changes a part the user
 * did not ask about.
 *
 * `recessed` drops the whole joint clear of the lip's angled support, which
 * reaches `LIP_TAPER_WIDTH` below the lip's own base plane. A retainer fused
 * inside that band would either back-fill the taper or come out thinner than
 * asked for, and neither is visible to a bounding-box or watertight check
 * (CLAUDE.md gotcha #10).
 *
 * On a bin with no lip the two placements coincide, which is correct rather
 * than an error: there is nothing above the rim to get out of the way of.
 */
export function slidePlateTopBelowWallTopMm(
  placement: LidSlideConfig['placement'],
  clearanceMm: number,
  hasLip: boolean
): number {
  const roofTop = clearanceMm + SLIDE_ROOF_TIP_MM;
  if (placement === 'flush' || !hasLip) return roofTop;
  return LIP_TAPER_WIDTH + roofTop;
}

/**
 * How far below the wall top the joint reaches: the plate's top plane, then the
 * plate, the shelf's tip and its gusset. A cavity has to be deeper than this.
 */
export function slideJointDepthBelowWallTopMm(
  slide: Pick<LidSlideConfig, 'placement' | 'clearanceMm'>,
  plateThicknessMm: number,
  hasLip: boolean
): number {
  const c = slide.clearanceMm;
  const shelfReach = c + SLIDE_BEARING_MM;
  return (
    slidePlateTopBelowWallTopMm(slide.placement, c, hasLip) +
    plateThicknessMm +
    SLIDE_SHELF_TIP_MM +
    shelfReach
  );
}

/**
 * How far below the wall top a solid bin's fill has to sit for the joint: the
 * joint itself, and a thin wall's lining, whose 45° chamfer back to the wall
 * starts at the joint's foot. The lining is fused after the pockets are cut,
 * so a chamfer reaching into the fill would refill a pocket against the wall.
 */
export function slideSolidRecessNeededMm(
  slide: Pick<LidSlideConfig, 'placement' | 'clearanceMm'>,
  plateThicknessMm: number,
  hasLip: boolean,
  wallThickness: number
): number {
  const liningRun = Math.max(0, SLIDE_MIN_CHANNEL_WALL_MM - wallThickness);
  return slideJointDepthBelowWallTopMm(slide, plateThicknessMm, hasLip) + liningRun;
}

/**
 * Resolve the sliding-lid geometry, or say why there is none.
 *
 * Every rejection is a real refusal to build, not a clamp: a channel that
 * silently shrank to fit would produce a plate that rattles out of a bin the
 * panel said was fine.
 */
export function resolveSlideLidPlan(input: SlideLidPlanInput): SlideLidPlan {
  const { slide, wallThickness, innerW, innerD } = input;

  // Style and shape gates first, so the panel can explain a design that
  // produces nothing rather than leaving the user to guess. Slotted is the
  // subtle one and it is the same conflict the tray rail has: `slotBuilder`
  // cuts divider slots into two opposite walls, which is exactly where the
  // channel runs, and the pipeline cuts after it fuses — so the slots would
  // notch the bearing faces.
  if (input.isSolid && input.cavityDepthMm <= 0) return NO_GEOMETRY('no-cavity');
  if (input.isTile) return NO_GEOMETRY('no-walls');
  if (input.isSlotted) return NO_GEOMETRY('slot-conflict');
  if (input.isPolygon) return NO_GEOMETRY('unsupported-shape');

  const c = slide.clearanceMm;
  const t = input.plateThicknessMm;

  // The wedge is whatever the plate can spare while keeping a real outer edge.
  // Reported through the rejection rather than clamped to nothing: a joint with
  // 0.1mm of engagement is a plate resting in a groove, not a captive one.
  const wedge = Math.min(SLIDE_WEDGE_MM, t - SLIDE_PLATE_EDGE_MIN_MM);
  if (wedge <= c) return NO_GEOMETRY('plate-too-thin');

  const travelsX = slideTravelsAlongX(slide.entrySide);
  // Canonical: travel along X, span along Y.
  // A thin wall's channel sits at the minimum wall's face, not its own.
  const channelWall = Math.max(wallThickness, SLIDE_MIN_CHANNEL_WALL_MM);
  const lining = channelWall - wallThickness;
  const travelInner = (travelsX ? innerW : innerD) - 2 * lining;
  const spanInner = (travelsX ? innerD : innerW) - 2 * lining;
  const entryWallMm = input.entryWallThicknessMm + lining;

  const halfSpan = spanInner / 2;
  const plateHalfSpan = halfSpan - c;
  const plateSpan = 2 * plateHalfSpan;
  if (plateSpan < MIN_PLATE_SPAN_MM) return NO_GEOMETRY('bin-too-narrow');

  // Shelf and retainer reach, measured inboard from the channel wall's face.
  // The shelf reaches further: it carries, and the retainer only has to hook
  // the chamfer. Past `c + wedge` the retainer's underside has already risen
  // clear of the plate's flat top, so more reach would block the opening
  // without adding engagement.
  const shelfReach = c + SLIDE_BEARING_MM;
  const roofReach = c + wedge;
  // Bearing has to leave the plate a floor between the two shelves.
  if (plateSpan - 2 * shelfReach < MIN_PLATE_SPAN_MM / 2) return NO_GEOMETRY('bin-too-narrow');

  const plateTopBelowWallTop = slidePlateTopBelowWallTopMm(slide.placement, c, input.hasLip);
  // Checked against the interior so a 1U bin is refused rather than shipped with
  // a channel through its floor.
  const needed = input.isSolid
    ? slideSolidRecessNeededMm(slide, t, input.hasLip, wallThickness)
    : slideJointDepthBelowWallTopMm(slide, t, input.hasLip);
  if (needed >= input.cavityDepthMm) return NO_GEOMETRY('bin-too-shallow');

  const detentRise = slide.detent
    ? Math.min(c * DETENT_RISE_FRACTION_OF_CLEARANCE, DETENT_MAX_RISE_MM)
    : 0;
  const detentRun = detentRise;

  // Canonical X: the far wall's inner face, and the entry wall's outer face.
  // The plate seats one clearance off the far wall — which is the hard stop —
  // and reaches the outer face at the entry, so a closed lid fills its own
  // notch and the bin reads as finished.
  const leadingX = -travelInner / 2 + c;
  const detentPeakX = leadingX + DETENT_POCKET_INSET_MM;
  const trailingX = travelInner / 2 + entryWallMm;
  const plateLength = trailingX - leadingX;
  if (plateLength < MIN_PLATE_LENGTH_MM) return NO_GEOMETRY('bin-too-short');

  // Bars run the cavity's whole straight stretch, corner arcs included. Running
  // one INTO the arc is harmless — past the tangent the bar is inside the bin's
  // own corner material and the fuse is a no-op — and stopping short of it
  // instead would leave the detent's ramp, which sits right at the far end,
  // with no shelf under it to grow from.
  const cornerR = Math.max(GRIDFINITY_SPEC.BOX_CORNER_RADIUS - channelWall, 0);
  const barXMin = -travelInner / 2;
  const barXMax = travelInner / 2;

  // MOUTH RELIEF geometry, shared by both walls. `roofTop` is the retainer's
  // own top plane and the travel envelope's ceiling, so the cut provably never
  // enters the lip's band. `reach` is how far inboard the cut has to clear:
  // the arc runs `cornerR` in, which can be past the shelf's own tip, and the
  // run-out needs room to come down at 45° from the retainer's tip.
  const roofTop = c + SLIDE_ROOF_TIP_MM;
  const reliefReach = Math.max(shelfReach, cornerR, roofReach) + roofTop;

  const bars: SlideLidBar[] = [];
  const mouthReliefs: SlideLidMouthRelief[] = [];
  for (const wall of ['yMin', 'yMax'] as const) {
    // `inward` points from this wall toward the cavity centre.
    const wallY = wall === 'yMin' ? -halfSpan : halfSpan;
    const inward = wall === 'yMin' ? 1 : -1;
    const at = (u: number): number => wallY + inward * u;

    // SHELF. Flat top at the plate's underside — the plate rests ON it, since
    // clearance is a side gap and gravity settles the plate onto its bearing.
    // Underside runs back to the wall at 45°, so the cantilever the reference
    // design leaves unsupported is not there to support.
    bars.push({
      wall,
      kind: 'shelf',
      xMin: barXMin,
      xMax: barXMax,
      section: [
        [at(0), -t],
        [at(shelfReach), -t],
        [at(shelfReach), -t - SLIDE_SHELF_TIP_MM],
        [at(0), -t - SLIDE_SHELF_TIP_MM - shelfReach],
      ],
    });

    // RETAINER. Underside on the plane `z = u - wedge`, which is exactly one
    // clearance above the plate's chamfer at every u the two share — that
    // parallelism is what makes the joint hold without a square roof to bridge.
    bars.push({
      wall,
      kind: 'retainer',
      xMin: barXMin,
      xMax: barXMax,
      section: [
        [at(0), -wedge],
        [at(roofReach), roofReach - wedge],
        [at(roofReach), roofReach - wedge + SLIDE_ROOF_TIP_MM],
        [at(0), roofTop],
      ],
    });

    // MOUTH RELIEF. The channel's own outline — both bars and the slot between
    // them — swept through the cavity's entry corner arc. Same `at(u)` frame as
    // the bars themselves, which is the point: the cut is the channel, so
    // whatever the channel needs clear is clear, and nothing else is.
    //
    // Its ceiling is the retainer's top plane, and NEVER above it. That plane
    // is also the travel envelope's, so the cut provably stays out of the lip's
    // band — but the reason that matters here is visual as much as structural:
    // the corner arc is a curved face, so wherever the cut crosses it the cut's
    // own face is left exposed. Held at the rail's top the exposed face is flush
    // with the rail's top and reads as part of it. Tip the ceiling UP to make
    // the arc above it self-supporting and the cut reaches a millimetre over the
    // rail instead, carving a plainly visible triangle out of the corner.
    //
    // The 45° run-out at the inboard end is therefore placed past `cornerR`,
    // clear of the arc, where it cuts nothing but open cavity.
    if (cornerR > 0) {
      mouthReliefs.push({
        wall,
        xMin: travelInner / 2 - cornerR,
        // Stops AT the cavity face, never past it. This cut's floor at the
        // wall is `-t - SLIDE_SHELF_TIP_MM - shelfReach`, well below the
        // notch's `-t`, and the shelf bars END at this face — so an overshoot
        // carves a pocket under the notch that nothing refills. The notch
        // reaches back 0.1 past this face, so the two still overlap and
        // neither boolean sees a coplanar seam.
        xMax: travelInner / 2,
        section: [
          // Down the wall, then out along the shelf's own 45° gusset.
          [at(0), -t - SLIDE_SHELF_TIP_MM - shelfReach],
          [at(shelfReach), -t - SLIDE_SHELF_TIP_MM],
          // `reliefReach` is at least `shelfReach + roofTop` and `roofTop` is
          // positive, so this point is always outboard of the one above it.
          [at(reliefReach), -t - SLIDE_SHELF_TIP_MM],
          // Up the inboard end, past the plate's slab to its top plane.
          [at(reliefReach), 0],
          // 45° up to the retainer's top plane, then flat back to the wall.
          [at(reliefReach - roofTop), roofTop],
          [at(0), roofTop],
        ],
      });
    }
  }

  // From the shelf gusset's root, so the gusset meets it, to the retainer's top.
  const wallLining: SlideLidWallLining | null =
    lining > 1e-6
      ? {
          bodyLengthMm: travelInner + 2 * channelWall,
          bodySpanMm: spanInner + 2 * channelWall,
          bodyCornerRadiusMm: GRIDFINITY_SPEC.BOX_CORNER_RADIUS,
          channelInsetMm: channelWall,
          cavityInsetMm: wallThickness,
          zMin: -t - SLIDE_SHELF_TIP_MM - shelfReach,
          zMax: roofTop,
          openings: [],
        }
      : null;

  const detents: SlideLidDetent[] = [];
  const detentPockets: SlideLidDetentPocket[] = [];
  // Only when the ramp has shelf either side of it to grow from, and the pocket
  // has plate either side of it to be a pocket rather than a notch.
  if (
    slide.detent &&
    detentRise > 0.05 &&
    detentPeakX - detentRun >= barXMin &&
    detentPeakX + detentRun <= trailingX - 1
  ) {
    for (const wall of ['yMin', 'yMax'] as const) {
      const wallY = wall === 'yMin' ? -halfSpan : halfSpan;
      const inward = wall === 'yMin' ? 1 : -1;
      // Kept off the shelf's own tip so the bump has a full-thickness shelf
      // under it rather than the thin free edge.
      const near = wallY + inward * 0.2;
      const far = wallY + inward * (shelfReach - 0.2);
      detents.push({
        peakX: detentPeakX,
        runMm: detentRun,
        riseMm: detentRise,
        yMin: Math.min(near, far),
        yMax: Math.max(near, far),
        baseZ: -t,
      });
      // The pocket: the bump's own footprint plus slack on every face, so the
      // two seat rather than interfere. Derived here, from the bump that was
      // just placed, for the reason the field's own note gives.
      detentPockets.push({
        centerX: detentPeakX,
        yMin: Math.min(near, far) - DETENT_POCKET_SLACK_MM,
        yMax: Math.max(near, far) + DETENT_POCKET_SLACK_MM,
        lengthMm: 2 * (detentRun + DETENT_POCKET_SLACK_MM),
        depthMm: detentRise + DETENT_POCKET_SLACK_MM,
      });
    }
  }

  // ENTRY NOTCH. A window through the entry wall wide enough for the plate and
  // tall enough for it to pass under the retainers.
  //
  // On a lipped bin it stops one clearance above the plate, leaving the wall
  // and the stacking lip over it as a lintel, so the bin stacks on all four
  // walls. Its underside is a bridge the width of the plate, which a slicer
  // handles; what it must never be is the lip's inward jut alone, hanging from
  // the corners with no wall under it — the thin-wall result of a notch that
  // starts at the cavity face and runs through the rim.
  //
  // It breaks the rim when there is nothing worth keeping there: a finger
  // catch carries that section of rim on the plate, and a lipless bin would
  // keep a sub-millimetre sliver of wall above the plate.
  //
  // The FLOOR is the one face that gets no clearance, and deliberately. Every
  // other face here is a sliding gap the plate must not touch, so it takes `c`.
  // The floor is the opposite: it is the shelf's own bearing plane, the surface
  // the plate rests on and gravity holds it against. Dropping it a clearance
  // leaves the plate cantilevered off the shelf ends across the wall — which is
  // exactly the span a thumb pushes on while inserting it — and leaves a step
  // in the opening at the height the eye reads as its floor. Held flush, the
  // bearing plane simply runs through the wall.
  const entryBreaksRim = slide.pull === 'catch' || !input.hasLip;
  const notchTopAboveWallTop = input.hasLip ? GRIDFINITY_SPEC.LIP_HEIGHT + 1 : 1;
  const entryNotch: SlideLidBox = {
    xMin: travelInner / 2 - 0.1,
    xMax: trailingX + 1,
    yMin: -plateHalfSpan - c,
    yMax: plateHalfSpan + c,
    zMin: -t,
    zMax: entryBreaksRim ? plateTopBelowWallTop + notchTopAboveWallTop : c,
  };

  // TRAVEL ENVELOPE. Spans the whole cavity, because the plate sweeps the whole
  // opening — unlike a click lid's perimeter ring, which only has to clear a
  // rail at the walls. Its top is the retainer's top plane so a recessed
  // channel's cutter never enters the lip's band.
  const travelEnvelope: SlideLidBox = {
    xMin: -travelInner / 2,
    xMax: travelInner / 2,
    yMin: -halfSpan,
    yMax: halfSpan,
    zMin: -t - SLIDE_KEEPOUT_CLEARANCE_MM,
    zMax: c + SLIDE_ROOF_TIP_MM,
  };

  // A catch is the rim section the notch removed, moved onto the plate: the
  // plate's full width, up to the lip's top plane, and only as thick as the
  // entry wall less one clearance. Not a millimetre deeper: the lip's inward
  // overhang is still there above the cavity and the bar has to slide under it.
  // On a lipless bin the catch ends at the wall top: adding the absent lip's
  // height would leave it standing far above the remaining sides.
  const isCatch = slide.pull === 'catch';
  // Overshooting the outer face; the footprint clip trims them back to it.
  const entryBars: SlideLidBar[] = isCatch
    ? []
    : bars.map((bar) => ({ ...bar, xMin: barXMax - 0.1, xMax: trailingX + 1 }));
  const bodyFootprint: SlideLidFootprint = {
    lengthMm: travelInner + 2 * entryWallMm,
    spanMm: spanInner + 2 * channelWall,
    cornerRadiusMm: GRIDFINITY_SPEC.BOX_CORNER_RADIUS,
  };
  const pullSpan = isCatch ? plateSpan : Math.min(Math.max(plateSpan * 0.3, 12), 40);
  const pullReach =
    slide.pull === 'tab'
      ? 6
      : slide.pull === 'notch'
        ? 5
        : slide.pull === 'groove'
          ? Math.min(SLIDE_GROOVE_OFFSET_MM, plateLength / 2)
          : isCatch
            ? plateTopBelowWallTop + (input.hasLip ? GRIDFINITY_SPEC.LIP_HEIGHT : 0)
            : 0;
  const pullDepth = isCatch
    ? Math.max(0, entryWallMm - c)
    : slide.pull === 'groove'
      ? Math.min(GROOVE_MAX_DEPTH_MM, t * GROOVE_MAX_DEPTH_FRACTION)
      : 0;

  // The bin's lip stands on the wall top: `lipTopZ` is `wallTopZ + LIP_HEIGHT`.
  const lipBase = plateTopBelowWallTop;
  let catchOutline: (readonly [number, number])[] | null = null;
  let lipNotch: SlideLidBox | null = null;
  const toCanonical = ([u, z]: readonly [number, number]): readonly [number, number] => [
    trailingX - u,
    z,
  ];
  // Down through the plate's full thickness, so the catch's ends are one flat
  // face over the plate's running-edge profile rather than stopping on it. It
  // only ever sits in the entry window, whose floor is the plate's underside.
  if (isCatch && input.hasLip && pullDepth > 0) {
    catchOutline = catchSection(lipBase, pullDepth, -t, input.lipTip ?? 'sharp').map(toCanonical);
    lipNotch = {
      xMin: trailingX - LIP_TAPER_WIDTH - 0.3,
      xMax: entryNotch.xMin + 0.1,
      yMin: entryNotch.yMin,
      yMax: entryNotch.yMax,
      // Under the retainers, whose underside meets the wall `wedge` below the
      // plate's top, so they end on the same plane as the cut lip. The shelf,
      // below the plate, runs on to the wall.
      zMin: -wedge - 0.05,
      zMax: entryNotch.zMax,
    };
  } else if (isCatch && pullDepth > 0) {
    catchOutline = [
      [trailingX - pullDepth, -t],
      [trailingX, -t],
      [trailingX, pullReach],
      [trailingX - pullDepth, pullReach],
    ];
  }

  return {
    rejection: null,
    geometry: {
      rotationDeg: ENTRY_ROTATION_DEG[slide.entrySide],
      entrySide: slide.entrySide,
      bars,
      detents,
      entryNotch,
      lipNotch,
      entryBreaksRim,
      wallLining,
      mouthReliefs,
      entryBars,
      bodyFootprint,
      travelEnvelope,
      plate: {
        spanMm: plateSpan,
        lengthMm: plateLength,
        thicknessMm: t,
        wedgeMm: wedge,
        cornerRadiusMm: cornerR,
        leadingX,
        trailingX,
        pull: slide.pull,
        pullSpanMm: pullSpan,
        pullReachMm: pullReach,
        pullDepthMm: pullDepth,
        catchSection: catchOutline,
        detentPockets,
      },
      plateTopBelowWallTopMm: plateTopBelowWallTop,
      // Clear of the bin once the leading edge passes the entry wall's outer
      // face — what the preview's slider runs to.
      travelMm: plateLength,
      freeSpanMm: plateSpan - 2 * shelfReach,
      clearanceMm: c,
    },
  };
}
