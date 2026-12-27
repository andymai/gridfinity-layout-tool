/**
 * Click-lock lid type definitions.
 *
 * The lid is a parametric companion piece of a bin design that mates with
 * the bin's stacking lip via angled rails on its underside. Its outer
 * footprint is auto-derived from the bin's dimensions (or cellMask polygon)
 * and its mating profile uses the bin's existing LIP_* constants so fit
 * tracks the lip spec automatically.
 *
 * Wall thickness and fit clearance are intentionally NOT user-configurable:
 * the click-lock geometry is a single validated set of numbers, and exposing
 * those knobs invited mis-prints. See `lidConstants.ts` for the live values.
 * The floor plate is the one exception ({@link LidConfig.topThicknessMm}) —
 * it mates with nothing, so thickening it can only add stiffness.
 */

import { isPartialMask, type CellMask } from '@/shared/utils/cellMask';
import { GRIDFINITY_SPEC } from '@/shared/printSettings/gridfinityGeometry';
import type { Cutout } from './cutout';

/**
 * Cap on {@link LidConfig.cutouts}.
 *
 * A lid's plate is one face, and past a couple of dozen shapes the boolean cost
 * dominates the build for no design any lid needs. Mirrored server-side in
 * `api/_lib/designerValidationConstants.ts`; the client actions refuse past it so
 * an honest oversized payload is rejected rather than silently truncated.
 */
export const MAX_LID_CUTOUTS = 24;

/**
 * The slice of a design the lid resolvers below read. Declared structurally
 * rather than importing `BinParams` from the folder barrel: the barrel
 * re-exports this module, so that import would form a `lid -> index -> lid`
 * cycle. `BinParams` satisfies this shape, so callers pass params straight in.
 */
export interface LidGeometrySource {
  readonly lid: LidConfig;
  readonly base: { readonly stackingLip: boolean; readonly magnetDepth: number };
  readonly cellMask?: CellMask;
  /** Read by the hinged plate floor, whose axis height follows the seam anchor. */
  readonly heightUnitMm: number;
}

/**
 * Per-side clearance in mm between the lid's mating profile and the bin's
 * stacking lip surface. Single FDM-validated value — no UI knob.
 */
export const LID_FIT_CLEARANCE = 0.25;

/**
 * Tiny safety floor for rounded rectangle corner radii (avoids OCCT
 * degeneracy when an inner inset equals the outer corner radius). Lives here
 * rather than in the worker's `lidConstants` because the lid cutout window
 * derives its corner radius from the same floor on the main thread.
 */
export const LID_MIN_CORNER_RADIUS = 0.1;

/**
 * Additional per-side relief (mm) given to the band of a magnetic lid that
 * plugs into the stacking lip. Magnets supply all the retention, so that band
 * only needs to locate the lid — any residual friction fights the magnets and
 * makes the lid feel like it has to be pressed and prised rather than snapped.
 *
 * Confined to the plug. It deliberately does NOT shrink the lid's outer
 * perimeter, which stays flush with the bin's on every attachment: the
 * perimeter is the visible seam, and a lid narrower than the bin it caps reads
 * as a mis-sized part however well it fits. Nor does it feed {@link lidAnchorZ}:
 * that would raise the seated plane by `2·√2·0.15 ≈ 0.42mm` and eat the
 * `LID_MAGNET_SEAT_GAP` (0.2mm) the corner posts rely on.
 */
export const LID_MAGNETIC_EXTRA_CLEARANCE = 0.15;

/**
 * Per-side plug relief (mm) for a snap-fit (click-rail) lid. The rail hooks the
 * lip and supplies the retention, so the plug only locates the lid; at zero
 * relief its outer face lands flush on the lip and the lid presses on rather
 * than snapping. Confined to the plug like {@link LID_MAGNETIC_EXTRA_CLEARANCE}.
 */
export const LID_SNAP_PLUG_CLEARANCE = 0.15;

export const LID_MATE_CLEARANCE_MIN_MM = 0;
export const LID_MATE_CLEARANCE_MAX_MM = 0.3;
export const LID_MATE_CLEARANCE_STEP_MM = 0.05;

export function lidTakesMateClearance(lid: Pick<LidConfig, 'attachment'>): boolean {
  return lid.attachment === 'magnetic' || lid.attachment === 'hinge';
}

/**
 * Per-side plug relief: a magnetic or snap-fit lid backs the plug off the lip so
 * it does not fight the retention. Withheld without a lip to hook or a
 * rectangular footprint, and from a click-rail lid with every rail off, since
 * each of those is a plain friction fit that has to keep full grip.
 */
export function resolveLidMateRelief(params: LidGeometrySource): number {
  if (!params.base.stackingLip || isPartialMask(params.cellMask)) return 0;
  const extra = lidTakesMateClearance(params.lid) ? (params.lid.mateClearanceMm ?? 0) : 0;
  if (params.lid.attachment === 'magnetic') return LID_MAGNETIC_EXTRA_CLEARANCE + extra;
  if (params.lid.attachment === 'hinge') return extra;
  const rails = params.lid.clickRails;
  const hasRail = rails.front || rails.back || rails.left || rails.right;
  if (params.lid.attachment === 'clickRails' && hasRail) return LID_SNAP_PLUG_CLEARANCE;
  return 0;
}

/** Lid outer corner radius (mm) BEFORE clearance subtraction. Lid-specific —
 *  do NOT use the bin's `BOX_CORNER_RADIUS` (3.75mm), which would shrink
 *  the wall and shift rails. */
export const LID_CORNER_RADIUS = 4;

/** Floor plate thickness (mm) when no magnet pockets are needed. Also the
 *  minimum and default for {@link LidConfig.topThicknessMm}. */
export const LID_TOP_THICKNESS_BASE = 0.8;

/**
 * Bounds for {@link LidConfig.topThicknessMm}. The floor at 0.8mm is four
 * layers at 0.2mm — enough to bridge, but thin enough to read as flimsy and
 * translucent on a large lid. The step lands on common layer heights so the
 * plate comes out at a whole number of layers.
 *
 * The ceiling only prices print time — nothing geometric binds it, because
 * {@link resolveLidCavityExtraMm} deepens the anchor by whatever the plate
 * grew, so a thicker plate makes the lid taller instead of filling the cavity
 * the lip has to enter. It sat at 5mm to keep a 6x4 lid off an hour of solid
 * infill, which is the wrong trade to make for the user: a lid that big is
 * exactly the one that bends, stiffness goes as the cube of thickness, and the
 * person reaching for this knob is spending print time on purpose (#4128).
 */
export const LID_TOP_THICKNESS_MIN_MM = LID_TOP_THICKNESS_BASE;
export const LID_TOP_THICKNESS_MAX_MM = 10;
export const LID_TOP_THICKNESS_STEP_MM = 0.2;

/** Minimum solid material above a magnet pocket (mm) so it can't punch
 *  through to the cavity face. */
export const LID_MAGNET_CEILING = 0.6;

/** Material the bin keeps below the pocket of a lid magnet (mm). */
export const LID_MAGNET_POST_FLOOR = 0.6;

/**
 * Radial gap (mm) kept between the lid's magnet boss and the stacking lip's
 * inner face. The magnet centre is inset from the nominal corner by
 * `LID_MAGNET_LIP_CLEARANCE + bossRadius`, so the boss hangs into the bin mouth
 * clear of the lip when the lid seats.
 *
 * Lives here rather than in the worker's `lidConstants` because three
 * main-thread callers need it — the compatibility checks, the panel, and the
 * grip-relief depth clamp, which has to know how close a mid-span edge magnet
 * sits to the wall it would cut into.
 */
export const LID_MAGNET_LIP_CLEARANCE = 3.5;

/** Radial plastic kept around a retention magnet inside its post/boss (mm).
 *  1.0mm (2–3 perimeters at a 0.4mm nozzle) keeps the corner post slim: because
 *  the magnet inset is `LID_MAGNET_LIP_CLEARANCE + bossRadius`, a thinner wall pulls the
 *  post's cavity-facing edge inboard (~1mm per 0.5mm of wall) while the boss's
 *  lip-side edge and the magnet mating stay put. */
export const LID_MAGNET_BOSS_WALL = 1.0;

/** Radial material kept around the magnet hole in its post/boss (mm). */
export function retentionBossRadius(holeDiameter: number): number {
  return holeDiameter / 2 + LID_MAGNET_BOSS_WALL;
}

/**
 * Gap (mm) from the nominal footprint edge to the boss. The clearance widens
 * the boss into the gap, because moving the magnet instead would put a new lid
 * off the magnets of a bin that is already printed.
 */
export function retentionBossGap(clearance: number | undefined): number {
  return LID_MAGNET_LIP_CLEARANCE - (clearance ?? 0) / 2;
}

/**
 * Distance (mm) from the nominal footprint edge to the magnet centre.
 *
 * Set so the lid's boss (radius {@link retentionBossRadius}) sits fully INBOARD
 * of the bin's stacking lip: `inset - bossRadius` is {@link retentionBossGap}, so
 * the boss can hang into the mouth without fouling the lip as the lid seats. The
 * bin's corner gusset then reaches back OUT to the interior walls to anchor
 * itself. Both parts use this same inset so their magnets stay coaxial.
 *
 * Here rather than in the worker's `retentionMagnetGeometry` for the same reason
 * {@link LID_MAGNET_LIP_CLEARANCE} is: main-thread callers need the boss
 * footprint. The lid cutout window is the one that forced the move — the editor
 * draws each boss as a keep-out, and it cannot import the worker.
 */
export function retentionMagnetInset(holeDiameter: number, clearance: number | undefined): number {
  return retentionBossGap(clearance) + retentionBossRadius(holeDiameter);
}

/**
 * Minimum solid floor kept below a tray recess (mm) so the recess can't break
 * through into the mating cavity, and the default that floor sits at.
 *
 * 1.6mm is eight layers at 0.2 — a tray holds things, so its floor is a load
 * path, not a bridge to close over. The original 0.8mm matched the plain-lid
 * plate and printed as a floor people described as extremely thin.
 */
export const LID_TRAY_FLOOR = 1.6;

/** Minimum rail length (mm) below which the worker drops the rail. */
export const LID_MIN_RAIL_LENGTH = 4;

/**
 * Bounds for {@link LidConfig.extraHeightMm} — the user-set extra internal
 * cavity depth added ABOVE the default one-grid-unit lid, so tall contents
 * poking out of a short bin are enclosed when the lid is on.
 * `0` = the standard lid (identical geometry to before this field existed).
 * Capped so the separately-printed lid stays within a typical printer's Z.
 *
 * NB: unrelated to the worker-side `LID_EXTRA_HEIGHT` (0.2mm squish fudge in
 * `lidConstants.ts`); this is a millimetre knob, hence the `_MM` suffix.
 */
export const LID_EXTRA_HEIGHT_MIN_MM = 0;
export const LID_EXTRA_HEIGHT_MAX_MM = 100;
export const LID_EXTRA_HEIGHT_STEP_MM = 1;

/** Bounds for {@link LidConfig.heightUnits}; the reachable range is narrower. */
export const LID_HEIGHT_UNITS_MIN = 1;
export const LID_HEIGHT_UNITS_MAX = 50;

/**
 * Available click-rail coverage options as a percentage of edge length.
 * Lower values save filament; higher values give more grip surface.
 * 100% = full edge-to-edge rails.
 */
export const LID_CLICK_RAIL_COVERAGE_MIN = 50;
export const LID_CLICK_RAIL_COVERAGE_MAX = 100;
/**
 * 5% rather than the requested 10% for one reason: `migrateClickRailCoverage`
 * snaps every persisted value to the nearest listed option, so dropping 75 would
 * silently re-render every design saved at three-quarter coverage as 70 — a real
 * change to a printed part, with no notice. A 5% step is finer than asked for,
 * costs nothing, and keeps 75 an exact stop.
 */
export const LID_CLICK_RAIL_COVERAGE_STEP = 5;

export const LID_CLICK_RAIL_COVERAGE_OPTIONS: readonly number[] = Array.from(
  {
    length:
      (LID_CLICK_RAIL_COVERAGE_MAX - LID_CLICK_RAIL_COVERAGE_MIN) / LID_CLICK_RAIL_COVERAGE_STEP +
      1,
  },
  (_, i) => LID_CLICK_RAIL_COVERAGE_MIN + i * LID_CLICK_RAIL_COVERAGE_STEP
);

/**
 * How the lid retains onto the bin. Mutually exclusive — a lid holds by
 * exactly one mechanism:
 * - `friction`: the mating shell wraps the lip; no positive retention.
 * - `clickRails`: tapered snap rails on each enabled wall (the historical
 *   behavior; sub-controlled by {@link LidConfig.clickRails}/`clickRailCoverage`).
 * - `magnetic`: press-fit magnets in corner bosses on both the lid and the
 *   bin's stacking lip bond the lid down. Independent of the
 *   lip's grip, so it survives wall cutouts a rail lid couldn't.
 * - `slide`: a flat plate captive in a half-dovetail channel fused to two
 *   opposite inner walls, entered from a third. The only mode that is not a
 *   cap: it has no mating shell, no cavity and no seam, so the knobs that
 *   describe those are forced off (see {@link LidSlideConfig}).
 * - `hinge`: interleaved knuckles on one wall carrying a 1.75mm filament pin,
 *   so the lid stays captive and swings rather than lifting off. It is the one
 *   mode whose name describes a CONSTRAINT rather than a hold: a hinge fixes
 *   one edge and says nothing about the other three, so what keeps the lid
 *   shut is its own sub-choice ({@link LidHingeCatch}). Mutual exclusion still
 *   holds — a hinged lid is not also a rail lid — but the rule reads more
 *   precisely as "exactly one mode owns the lid/bin interface".
 */
export type LidAttachment = 'friction' | 'clickRails' | 'magnetic' | 'slide' | 'hinge';
export const LID_ATTACHMENTS: readonly LidAttachment[] = [
  'friction',
  'clickRails',
  'magnetic',
  'slide',
  'hinge',
] as const;

/** The joints a tray's underside can be: each fits over the lip of the bin below.
 * Mirrored by `VALID_LID_ATTACHMENTS` in `api/_lib/designerLidValidation.ts`. */
export type TrayAttachment = Extract<LidAttachment, 'friction' | 'clickRails' | 'magnetic'>;
export const TRAY_ATTACHMENTS: readonly TrayAttachment[] = [
  'friction',
  'clickRails',
  'magnetic',
] as const;

/** A tray has no sliding or hinged form, so either loads as Friction. */
export function trayAttachmentOf(attachment: string): TrayAttachment {
  return TRAY_ATTACHMENTS.find((one) => one === attachment) ?? 'friction';
}

/**
 * Where a sliding lid's channel sits relative to the bin's rim.
 *
 * - `recessed`: the channel hangs immediately under the stacking lip, so the
 *   bin keeps the lip and stays stackable. The lip on the entry wall is
 *   notched across the opening for the plate to pass.
 * - `flush`: the plate's top face is level with the wall top and the wall's own
 *   material is the retainer. There is no room for a stacking lip at that
 *   height, so this placement requires `base.stackingLip: false` — enforced as
 *   a compatibility blocker rather than silently forced, since turning the lip
 *   off changes a part the user did not ask about.
 */
export type LidSlidePlacement = 'recessed' | 'flush';
export const LID_SLIDE_PLACEMENTS: readonly LidSlidePlacement[] = ['recessed', 'flush'] as const;

/**
 * How the user gets a purchase on the plate to pull it open.
 *
 * - `none`: a bare edge. Only sensible alongside a cutout the user has drawn.
 * - `notch`: a scallop bitten out of the plate's outer edge. Keeps a flush lid
 *   flush and prints without support, since the plate lies flat on the bed.
 * - `tab`: a lug standing proud of the outer edge, in the plate's own plane —
 *   NOT above it, so the plate still prints flat and a flush lid still clears
 *   anything stacked over it. It reaches out past the bin's face, which is what
 *   makes it grabbable with gloves on.
 * - `catch`: a bar standing up from the plate's outer edge to the top of the
 *   stacking rim, as wide as the plate. It is the section of rim the entry
 *   notch removed, carried on the lid: shut, the rim reads continuous; open,
 *   the whole width is a pull. Confined to the entry wall's thickness so it
 *   passes under the lip's inward overhang and clears a stacked bin's feet.
 * - `groove`: a mirrored pair of shallow fingernail grooves across the plate's
 *   top face, set in from the outer edge with a beam between them — one to
 *   pull the lid open, one to push it shut. Leaves the outline untouched.
 */
export type LidSlidePull = 'none' | 'notch' | 'tab' | 'catch' | 'groove';
export const LID_SLIDE_PULLS: readonly LidSlidePull[] = [
  'none',
  'notch',
  'tab',
  'catch',
  'groove',
] as const;

/**
 * Per-side sliding clearance (mm) between the plate and its channel.
 *
 * Exposed, unlike every other lid fit number, because a sliding fit is the one
 * that varies with printer and material rather than with geometry: the same
 * clearance that glides on one machine binds on the next. The half-dovetail
 * absorbs a range of it (the wedge takes up slop instead of rattling), which is
 * what makes a knob safe to offer at all.
 *
 * 0.25 matches {@link LID_FIT_CLEARANCE} and is the value the channel's bearing
 * overlap is sized against.
 */
export const LID_SLIDE_CLEARANCE_MIN_MM = 0.1;
export const LID_SLIDE_CLEARANCE_MAX_MM = 0.6;
export const LID_SLIDE_CLEARANCE_DEFAULT_MM = 0.25;
export const LID_SLIDE_CLEARANCE_STEP_MM = 0.05;

/**
 * Floor (mm) on a sliding lid's plate thickness.
 *
 * Eight layers at 0.2. A capping lid is held on all four sides by its own shell
 * and can be the 0.8mm {@link LID_TOP_THICKNESS_BASE}; a sliding plate is a
 * beam supported on two edges, and it also has to carry the retaining chamfer
 * through its own section — at 0.8mm that chamfer resolves to 0.2mm and the
 * joint barely engages. Lives here rather than in `slideLidPlan` because
 * {@link resolveLidPlateThickness} applies it and the plan reads the result;
 * the other direction would close an import cycle.
 */
export const LID_SLIDE_PLATE_MIN_MM = 1.6;

/** Sliding-lid configuration. Read only when `attachment === 'slide'`. */
export interface LidSlideConfig {
  /** See {@link LidSlidePlacement}. */
  readonly placement: LidSlidePlacement;
  /**
   * The wall the plate enters and leaves through. The two walls PERPENDICULAR
   * to it carry the channel; this one carries the notch.
   *
   * Explicit rather than derived from the footprint's long axis: a dispenser
   * faces a particular way in a drawer, and rotating the whole design to change
   * which face opens is not a substitute for choosing.
   */
  readonly entrySide: LidRailSide;
  /** Per-side sliding clearance (mm). See {@link LID_SLIDE_CLEARANCE_DEFAULT_MM}. */
  readonly clearanceMm: number;
  /** See {@link LidSlidePull}. */
  readonly pull: LidSlidePull;
  /**
   * Ramped bump on the shelf that the plate's trailing edge clicks past, so a
   * knocked or tipped bin does not shed its lid — the failure the feature
   * request opens with.
   *
   * Ramped rather than square on both counts that matter: it prints without
   * support (it grows out of the shelf at 45°), and it can be pushed past by
   * hand, so the plate still comes all the way out. The end stop at the closed
   * end is unconditional and has no flag — a plate that can overshoot its own
   * seat has no defined closed position.
   */
  readonly detent: boolean;
}

/**
 * Whether this lid is a sliding plate.
 *
 * Takes the config rather than the whole design so it can be used inside
 * {@link resolveLidPlateThickness} and friends, which several modules reach
 * before they have a full `BinParams`. Deliberately does NOT consult
 * `lid.enabled`: the resolvers it gates are asked about the shape of the lid a
 * design describes, not about whether one is being built today.
 */
export function isSlideLid(lid: Pick<LidConfig, 'attachment'>): boolean {
  return lid.attachment === 'slide';
}

/**
 * This design's sliding-lid config, or the factory one when it carries no
 * opinion.
 *
 * The single reader for {@link LidConfig.slide}: the field is absent on every
 * design that has never used a sliding lid, and every consumer would otherwise
 * need its own fallback — which is one more place for the default to drift.
 */
export function resolveLidSlide(lid: Pick<LidConfig, 'slide'>): LidSlideConfig {
  return lid.slide ?? DEFAULT_LID_SLIDE_CONFIG;
}

/** True when this config is the factory one, so migration can drop it. */
export function isDefaultLidSlide(slide: LidSlideConfig): boolean {
  return (
    slide.placement === DEFAULT_LID_SLIDE_CONFIG.placement &&
    slide.entrySide === DEFAULT_LID_SLIDE_CONFIG.entrySide &&
    slide.clearanceMm === DEFAULT_LID_SLIDE_CONFIG.clearanceMm &&
    slide.pull === DEFAULT_LID_SLIDE_CONFIG.pull &&
    slide.detent === DEFAULT_LID_SLIDE_CONFIG.detent
  );
}

/** Factory sliding-lid config. Only read when the attachment is `'slide'`. */
export const DEFAULT_LID_SLIDE_CONFIG: LidSlideConfig = {
  // Keeps the bin a Gridfinity bin: the lip survives and nothing else in the
  // design has to change to try the feature out.
  placement: 'recessed',
  entrySide: 'front',
  clearanceMm: LID_SLIDE_CLEARANCE_DEFAULT_MM,
  pull: 'notch',
  detent: true,
} as const;

/* ──────────────────────────────────────────────────────────────────────
 * Hinged lid
 * ──────────────────────────────────────────────────────────────────── */

/**
 * How a hinged lid is held SHUT. The hinge itself only controls one edge —
 * without a catch the lid is held closed by nothing but its own weight.
 *
 * - `none`: bare. Honest for a lid that only keeps dust out, and the right
 *   answer when the design already has a cutout the user grabs instead.
 * - `detent`: a ramped bump on the wall opposite the axis that the lid's edge
 *   clicks past. Reuses the click-rail cross-section, prints without support,
 *   and can be pushed past by hand.
 * - `magnets`: a press-fit pair in bosses on the lid edge and the bin's lip.
 *   The strongest hold and the only one that survives a wall cutout opposite
 *   the hinge, at the cost of two magnets the user has to source.
 */
export type LidHingeCatch = 'none' | 'detent' | 'magnets';
export const LID_HINGE_CATCHES: readonly LidHingeCatch[] = ['none', 'detent', 'magnets'] as const;

/**
 * Nominal diameter (mm) of the pin the hinge is designed around: a plain
 * 1.75mm filament offcut, which every user of this app has by definition.
 */
export const LID_HINGE_PIN_MM = 1.75;

/**
 * Running bore (mm) through the knuckles. 0.25 over the pin, the same
 * per-side working clearance a Gridfinity foot takes in its cell — loose
 * enough to swing freely on a printer that already seats bins, tight enough
 * that the lid does not rattle.
 */
export const LID_HINGE_BORE_MM = 2.0;

/**
 * Bore (mm) of the ENTRY knuckle only — undersized so the pin press-fits
 * there and cannot walk out, while every other knuckle stays a running fit.
 * The far end is left open on purpose: the hinge stays serviceable, because a
 * second offcut drives the pin back out.
 */
export const LID_HINGE_ENTRY_BORE_MM = 1.85;

/**
 * Material (mm) around the bore. Sets the barrel radius, and with it both how
 * far the knuckles stand proud of the rim and how much lip the notch eats —
 * so it is a geometry constant, not a knob.
 */
export const LID_HINGE_KNUCKLE_WALL_MM = 1.2;

/** Outer radius (mm) of the hinge barrel. Derived so the two cannot drift. */
export const LID_HINGE_BARREL_RADIUS_MM = LID_HINGE_BORE_MM / 2 + LID_HINGE_KNUCKLE_WALL_MM;

/**
 * Gap (mm) between the barrel's outer surface and the wall's outer face.
 *
 * Sitting the barrel exactly TANGENT to that face is the obvious construction
 * and the wrong one. Tangency means the cylinder meets the plane along a single
 * line, and a boolean over a knife-edge contact is where kernels produce
 * slivers and coincident faces: it showed up here as broken parity in the
 * column probes — an odd crossing count, which `meshAssertions` warns reads a
 * lower surface as an upper one — while every mesh statistic stayed plausible.
 *
 * A small deliberate relief removes the degeneracy, and it reads better: the
 * barrel becomes a distinct element with its own shadow line instead of
 * smearing into the wall face. The footprint is unaffected either way, since
 * this only ever moves the barrel further INBOARD.
 */
export const LID_HINGE_FACE_RELIEF_MM = 0.2;

/**
 * Where the lid comes to rest, in degrees from shut.
 *
 * Past vertical on purpose: at 90° a lid balances and falls shut on the hand
 * reaching into the bin, and every impact is taken by the pin. Past it, gravity
 * holds the lid open and the load sits on two broad butting faces instead.
 *
 * It costs nothing to build — the faces that butt are the trim planes the
 * swing clearance already requires, so this number IS that trim's angle.
 */
export const LID_HINGE_STOP_ANGLE_DEG = 105;

/**
 * Extra reach (mm) the stop lobe gets past the corner it lands on.
 *
 * The lobe only has to REACH the bin's lip-top outer corner — the stop angle is
 * set by the trim plane's tilt, not by this, because a plane through the axis
 * contains that corner at one angle whatever its radius. So this is margin
 * against tessellation and print tolerance, and nothing more. Every millimetre
 * of it is a millimetre the lobe sweeps outside the bin's footprint while the
 * lid is open, which is why it is small.
 */
export const LID_HINGE_STOP_MARGIN_MM = 0.15;

/**
 * Distance (mm) the hinge axis sits inboard of the wall's outer face: the
 * barrel's radius plus the face relief. Stated once here because the plan
 * places the barrel from it and {@link hingePlateFloorMm} sizes the plate from
 * it; two copies would be two chances for the stop to miss its corner.
 */
export const LID_HINGE_AXIS_INSET_MM = LID_HINGE_BARREL_RADIUS_MM + LID_HINGE_FACE_RELIEF_MM;

/**
 * Material (mm) the lid's top face keeps above the crown of the stop lobe.
 *
 * The export lays the lid on its top face, so anything standing above that
 * face is a foot the plate balances on and the whole plate then prints on
 * supports. The lobe is the tallest thing on a hinged lid: at rest it points
 * almost straight up, because the corner it has to reach after the swing is
 * below and outboard of the axis. Past the lobe itself this is tangent
 * avoidance, as {@link LID_HINGE_FACE_RELIEF_MM} is for the barrel.
 */
export const LID_HINGE_PLATE_CLEARANCE_MM = 0.3;

/**
 * Angular width (deg) of the stop lobe on each lid knuckle.
 *
 * Wide enough to be a lug rather than a knife edge, narrow enough that the
 * barrel still reads as one continuous cylinder: at this width the lobe adds
 * ~0.7mm to the knuckle's silhouette at its peak, which looks like the cam it
 * is. Its leading face is the trim plane itself, so widening it can only ever
 * move the trailing edge — the stop angle cannot drift with this number.
 */
export const LID_HINGE_STOP_SECTOR_DEG = 24;

/**
 * Edge break (mm) on both lips of the hinge seam.
 *
 * The gap itself is constant for free (both faces are surfaces of revolution
 * about the axis), but a bare 0.25mm hairline at FDM resolution reads as a
 * part that did not quite fit. Chamfering both sides turns it into a shadow
 * groove that reads as intent, breaks the two edges that would scuff first,
 * and gives the nose's first layer somewhere to go when it spreads.
 */
export const LID_HINGE_SEAM_CHAMFER_MM = 0.4;

/**
 * Per-side running clearance (mm) between a knuckle and its neighbour, and
 * between the barrel and the pocket it swings in.
 *
 * Exposed for the same reason {@link LID_SLIDE_CLEARANCE_DEFAULT_MM} is, and
 * no other lid fit number: a running fit is the one that varies with printer
 * and material rather than with geometry. Filament itself runs 1.70-1.80mm,
 * so the pin this hinge is built around is not even a fixed diameter.
 */
export const LID_HINGE_FIT_MIN_MM = 0.15;
export const LID_HINGE_FIT_MAX_MM = 0.4;
export const LID_HINGE_FIT_DEFAULT_MM = 0.25;
export const LID_HINGE_FIT_STEP_MM = 0.05;

/**
 * Target knuckle width (mm) the layout aims for before rounding to an odd
 * count. Wide enough that a knuckle root is not a stress riser, narrow enough
 * that a 1u wall still gets three.
 */
export const LID_HINGE_KNUCKLE_TARGET_MM = 11;

/**
 * Rail coverage a hinged lid's detent takes, as a fraction of its wall.
 *
 * Shorter than any coverage the click-rail control offers, and deliberately: a
 * click-lock lid is meant to resist being lifted anywhere along its edge, while
 * a hinged lid is meant to be FLIPPED. A full-length rail opposite a hinge is a
 * lid that has to be prised. Centred, which is where an unsupported free edge
 * lifts first.
 */
export const LID_HINGE_DETENT_COVERAGE = 0.4;

/** Narrowest knuckle (mm) worth building. Below it the root snaps off. */
export const LID_HINGE_KNUCKLE_MIN_MM = 5;

/** Bounds on the knuckle count within one run. Always odd — see the plan. */
export const LID_HINGE_MIN_KNUCKLES = 3;
export const LID_HINGE_MAX_KNUCKLES = 15;

/**
 * How far (mm) the barrel stays clear of each corner of its wall.
 *
 * The corner is where the hinge wall and its neighbours meet, and it is also
 * where the lid's side shells come down. Keeping the barrel out of it leaves
 * the corner intact for both.
 */
export const LID_HINGE_CORNER_INSET_MM = 3;

/**
 * Shortest surviving stretch (mm) of wall that can carry a knuckle group.
 *
 * A run has to hold at least {@link LID_HINGE_MIN_KNUCKLES} at the minimum
 * width to be worth anything; below that the stretch is skipped rather than
 * filled with knuckles too small to hold.
 */
export const LID_HINGE_MIN_RUN_MM = LID_HINGE_MIN_KNUCKLES * LID_HINGE_KNUCKLE_MIN_MM;

/**
 * Hinged-lid configuration. Read only when `attachment === 'hinge'`.
 *
 * Deliberately three fields. The knuckle layout is derived from the wall
 * (see `@/shared/utils/hingeLidPlan`) because a count is not a choice anyone
 * has a basis to make, and the bore is fixed because the pin is fixed. What
 * is left is the two things that are genuinely the user's: which way the bin
 * opens, and what holds it shut — plus the one fit number that varies by
 * machine.
 */
export interface LidHingeConfig {
  /**
   * The wall the axis runs along.
   *
   * Explicit rather than derived from the footprint, for the same reason
   * {@link LidSlideConfig.entrySide} is: a bin faces a particular way in a
   * drawer, and rotating the whole design to change which way the lid opens
   * is not a substitute for choosing.
   */
  readonly side: LidRailSide;
  /** See {@link LidHingeCatch}. */
  readonly catchMode: LidHingeCatch;
  /** Per-side running clearance (mm). See {@link LID_HINGE_FIT_DEFAULT_MM}. */
  readonly fitClearanceMm: number;
}

/**
 * Whether this lid is hinged.
 *
 * Takes the config rather than the whole design, and deliberately does NOT
 * consult `lid.enabled` — both for the same reasons {@link isSlideLid} does
 * not.
 */
export function isHingeLid(lid: Pick<LidConfig, 'attachment'>): boolean {
  return lid.attachment === 'hinge';
}

/**
 * This design's hinge config, or the factory one when it carries no opinion.
 *
 * The single reader for {@link LidConfig.hinge}: the field is absent on every
 * design that has never used a hinge, and every consumer would otherwise need
 * its own fallback — which is one more place for the default to drift.
 */
export function resolveLidHinge(lid: Pick<LidConfig, 'hinge'>): LidHingeConfig {
  return lid.hinge ?? DEFAULT_LID_HINGE_CONFIG;
}

/** True when this config is the factory one, so migration can drop it. */
export function isDefaultLidHinge(hinge: LidHingeConfig): boolean {
  return (
    hinge.side === DEFAULT_LID_HINGE_CONFIG.side &&
    hinge.catchMode === DEFAULT_LID_HINGE_CONFIG.catchMode &&
    hinge.fitClearanceMm === DEFAULT_LID_HINGE_CONFIG.fitClearanceMm
  );
}

/** Factory hinge config. Only read when the attachment is `'hinge'`. */
export const DEFAULT_LID_HINGE_CONFIG: LidHingeConfig = {
  // The wall furthest from the user in a drawer, so the open lid falls away
  // from the hand rather than across the opening.
  side: 'back',
  catchMode: 'detent',
  fitClearanceMm: LID_HINGE_FIT_DEFAULT_MM,
} as const;

/** The wall opposite a hinge — where the catch and the thumb lift belong. */
export function hingeOppositeSide(side: LidRailSide): LidRailSide {
  switch (side) {
    case 'front':
      return 'back';
    case 'back':
      return 'front';
    case 'left':
      return 'right';
    case 'right':
      return 'left';
  }
}

/**
 * Bounds for the dedicated lid-retention magnet. Separate from
 * the bin's `base` magnet so a design can hold its lid with a different magnet
 * than it uses in its feet. Defaults to the common 6mm × 2mm disc. The diameter
 * steps on the shared `MAGNET_DIAMETER_STEP_MM` grid, the depth on its own.
 */
export const LID_MAGNET_DIAMETER_MIN_MM = 3;
export const LID_MAGNET_DIAMETER_MAX_MM = 15;
export const LID_MAGNET_HOLE_LIMITS = {
  min: LID_MAGNET_DIAMETER_MIN_MM,
  max: LID_MAGNET_DIAMETER_MAX_MM,
};
export const LID_MAGNET_DIAMETER_DEFAULT_MM = 6.5;
export const LID_MAGNET_CLEARANCE_DEFAULT_MM = 0.5;
export const LID_MAGNET_DEPTH_MIN_MM = 1;
export const LID_MAGNET_DEPTH_MAX_MM = 6;
export const LID_MAGNET_DEPTH_DEFAULT_MM = 2;
export const LID_MAGNET_DEPTH_STEP_MM = 0.5;

/**
 * Bounds for the optional edge-retention magnets. Four corner
 * magnets pin only the corners of a lid, so on a large lid the middle of a long
 * unsupported span bows up. `edgeMagnets` adds this many extra magnets along
 * each sufficiently long edge — evenly spaced between the corners — pulling the
 * centre of the span down too.
 *
 * `0` = the classic four-corner lid, and the default, so every older design
 * regenerates byte-identically. The magnets only materialise on edges long
 * enough to keep each one clear of its neighbours and the corners (see
 * `retentionMagnetPositions`), so a small lid with a non-zero count simply gets
 * none — the count is a ceiling, not a guarantee.
 */
export const LID_MAGNET_EDGE_COUNT_MIN = 0;
export const LID_MAGNET_EDGE_COUNT_MAX = 3;
export const LID_MAGNET_EDGE_COUNT_DEFAULT = 0;
export const LID_MAGNET_EDGE_COUNT_STEP = 1;

/**
 * Bounds for the {@link LidTrayConfig} recess — a shallow tray shelled into the
 * lid's top face (offered only when the lid has no stackable baseplate). Depth
 * is how far the recess sinks below the top surface; wall is the rim thickness
 * kept between the recess and the lid's outer perimeter.
 */
export const LID_TRAY_DEPTH_MIN_MM = 1;
export const LID_TRAY_DEPTH_MAX_MM = 30;
export const LID_TRAY_DEPTH_DEFAULT_MM = 4;
export const LID_TRAY_WALL_MIN_MM = 1;
export const LID_TRAY_WALL_MAX_MM = 10;
export const LID_TRAY_WALL_DEFAULT_MM = 2;
export const LID_TRAY_DIMENSION_STEP_MM = 0.5;

/** Dedicated lid-retention magnet dimensions (mm). See {@link LidAttachment}. */
export interface LidMagnetConfig {
  /** The hole, not the magnet: `clearance` is already in it. */
  readonly diameter: number;
  /** The part of `diameter` that is clearance (mm). It changes no geometry. */
  readonly clearance?: number;
  readonly depth: number;
  /**
   * Extra magnets placed along each long edge, between the corners (issue
   *). Anti-sag reinforcement for large lids — `0` keeps the four-corner
   * lid. Bounded by {@link LID_MAGNET_EDGE_COUNT_MIN}/{@link LID_MAGNET_EDGE_COUNT_MAX};
   * only actually placed on edges long enough to space them clear of the
   * corners, so the value is a ceiling per edge rather than a guarantee.
   */
  readonly edgeMagnets: number;
}

/**
 * Shelled "tray" recess on the lid's top face. Only meaningful
 * when the lid is NOT stackable — a stack grid and a recess can't share the
 * top surface, so `resolveLidInputs` forces `enabled` off when `stackableTop`
 * is on.
 */
export interface LidTrayConfig {
  readonly enabled: boolean;
  readonly depthMm: number;
  readonly wallMm: number;
}

/**
 * Effective floor-plate thickness (mm) — a FLOOR, never a cap, so no
 * combination of settings can punch a magnet pocket into the cavity or break
 * through a tray recess.
 *
 * The single source of truth: the worker, the preview, the thumbnail, and the
 * export assembly all size and position the lid from this.
 *
 * `topThicknessMm` measures a different surface depending on whether a tray is
 * cut into the top. Without one it is the whole plate. With one it is the
 * material left UNDER the recess — the dimension a user actually cares about,
 * since that is the tray's own floor. Treating it as the whole plate made the
 * knob inert: `max(plate, recess + floor)` pinned a default 4mm tray at 4.8mm,
 * so every value below that changed nothing visible and the floor was always
 * the bare minimum.
 */
export function resolveLidPlateThickness(params: LidGeometrySource): number {
  const { lid, base } = params;
  // A sliding lid IS the plate — no stack grid over it, no recess in it, no
  // magnet pocket under it, because `isSlideLid` forces all three off. Its
  // thickness is therefore the knob alone, and every term below would be
  // reading a field the geometry does not build.
  if (isSlideLid(lid)) return Math.max(LID_SLIDE_PLATE_MIN_MM, lid.topThicknessMm);
  // The hinge floor bounds the WHOLE plate, tray or not: it is the top face
  // the stop lobe has to stay under, and a tray is cut into that face.
  const hingeNeed = isHingeLid(lid) ? hingePlateFloorMm(params) : 0;
  if (lid.tray.enabled && !lid.stackableTop) {
    // A tray forces `stackableTop` off, so magnet pockets can't also apply.
    return Math.max(
      LID_TOP_THICKNESS_BASE,
      hingeNeed,
      lid.tray.depthMm + Math.max(lid.topThicknessMm, LID_TRAY_FLOOR)
    );
  }
  const magnetNeed =
    lid.magnetHoles && lid.stackableTop ? base.magnetDepth + LID_MAGNET_CEILING : 0;
  return Math.max(LID_TOP_THICKNESS_BASE, hingeNeed, lid.topThicknessMm, magnetNeed);
}

/** The two inputs the hinge axis height depends on. */
export type HingeAxisSource = Pick<LidGeometrySource, 'heightUnitMm'> & {
  readonly lid: Pick<LidConfig, 'extraHeightMm'>;
};

/**
 * Height (mm) of the hinge axis above the bin's lip top.
 *
 * The axis is the plate's underside, expressed in the bin's frame through the
 * seam anchor. The plate's own growth is folded into the cavity extra
 * ({@link resolveLidCavityExtraMm}), so it cancels out of the underside's
 * height and only the height unit and the extra-height knob remain. That is
 * what lets the plate floor below read this without first knowing the plate.
 */
export function hingeAxisAboveLipTopMm(params: HingeAxisSource): number {
  return (
    -LID_TOP_THICKNESS_BASE -
    lidAnchorZ(params.heightUnitMm, LID_FIT_CLEARANCE, builtExtraHeightMm(params))
  );
}

/**
 * Axis height (mm) above the lip top on a stock hinged lid: no extra height
 * and the standard height unit.
 */
export function hingeStockAxisAboveLipTopMm(): number {
  return -LID_TOP_THICKNESS_BASE - lidAnchorZ(GRIDFINITY_SPEC.HEIGHT_UNIT, LID_FIT_CLEARANCE);
}

/**
 * Height (mm) of the hinge axis above the corner the lid stops against: the
 * top outer corner of the bin's hinge wall.
 *
 * Wherever the axis sits higher above the rim than on a stock lid, from extra
 * height or a taller height unit, the bin's hinge wall rises to make up the
 * difference, so this never exceeds the stock height. Keeping it there keeps
 * the stop lobe, the plate floor and the trim plane as small and as steep as
 * on a stock lid.
 */
export function hingeAxisAboveStopMm(params: HingeAxisSource): number {
  return Math.min(hingeAxisAboveLipTopMm(params), hingeStockAxisAboveLipTopMm());
}

/**
 * Radius (mm) of the stop lobe, measured from the axis.
 *
 * The lid comes to rest when its trim face meets the stop corner,
 * `LID_HINGE_AXIS_INSET_MM` outboard of the axis and
 * {@link hingeAxisAboveStopMm} below it. The lobe only has to REACH that
 * corner: its angle is the trim plane's business.
 */
export function hingeStopRadiusMm(params: HingeAxisSource): number {
  return (
    Math.hypot(LID_HINGE_AXIS_INSET_MM, hingeAxisAboveStopMm(params)) + LID_HINGE_STOP_MARGIN_MM
  );
}

/**
 * Floor (mm) on a hinged lid's plate thickness.
 *
 * The export lays the lid on its top face, so the plate has to be the tallest
 * thing on it: the stop lobe, which points up at rest, has to sit under that
 * face or the plate balances on it and prints on supports. Rounded up to the
 * thickness step so the stepper can land on it.
 */
export function hingePlateFloorMm(params: HingeAxisSource): number {
  const need = hingeStopRadiusMm(params) + LID_HINGE_PLATE_CLEARANCE_MM;
  const steps = Math.ceil(need / LID_TOP_THICKNESS_STEP_MM - 1e-9);
  return Math.round(steps * LID_TOP_THICKNESS_STEP_MM * 10) / 10;
}

/**
 * The thickness breakdown a tray lid's UI reports: what the user set, what the
 * recess takes, and what the plate ends up at. Derived from the same resolver
 * the geometry uses so the readout can't drift from the printed part.
 */
export function resolveLidTrayBreakdown(params: LidGeometrySource): {
  /** Solid material left below the recess. */
  readonly floorMm: number;
  /** Depth of the recess cut into the top face. */
  readonly recessMm: number;
  /** Total plate thickness — floor plus recess. */
  readonly overallMm: number;
} | null {
  if (!params.lid.tray.enabled || params.lid.stackableTop) return null;
  if (isSlideLid(params.lid)) return null;
  const overallMm = resolveLidPlateThickness(params);
  return {
    floorMm: overallMm - params.lid.tray.depthMm,
    recessMm: params.lid.tray.depthMm,
    overallMm,
  };
}

/**
 * The extra height (mm) a lid is built with: the knob's, or more where a short
 * height unit leaves the skirt no room to take the stacking lip under the plate.
 */
export function builtExtraHeightMm(params: HingeAxisSource): number {
  return Math.max(params.lid.extraHeightMm, LID_MIN_DEPTH_MM - params.heightUnitMm);
}

/**
 * Total cavity depth (mm) added below the standard one-grid-unit lid — the
 * {@link builtExtraHeightMm} PLUS however much the floor plate grew past its 0.8mm
 * baseline. Feeds `lidAnchorZ`/`lidWallBottomZ` everywhere.
 *
 * Why the plate growth belongs here: the floor is built downward from the top
 * face (`Z ∈ [-plateThickness, 0]`), so every millimetre of extra plate eats a
 * millimetre of the cavity the bin's stacking lip has to enter. Past
 * `|anchorZ|` (~2.09mm) the plate fills the lip's space outright and the lid
 * can no longer seat — a 5mm plate leaves a solid block with a 0.79mm skirt.
 * Deepening the anchor in lockstep keeps the plate-to-anchor gap constant, so
 * the lid just gets taller (exactly what `extraHeightMm` already does).
 */
export function resolveLidCavityExtraMm(params: LidGeometrySource): number {
  // There is no cavity on a sliding lid, so there is nothing for either term to
  // deepen. Returning the plate's growth anyway would feed `lidAnchorZ` a seam
  // plane for a joint this lid does not have, and `tallLidShortBin` would warn
  // about a lever arm that is not there.
  if (isSlideLid(params.lid)) return 0;
  return builtExtraHeightMm(params) + (resolveLidPlateThickness(params) - LID_TOP_THICKNESS_BASE);
}

/** Wall sides that can carry a click rail. Same axis convention as the bin. */
export type LidRailSide = 'front' | 'back' | 'left' | 'right';
export const LID_RAIL_SIDES: readonly LidRailSide[] = ['front', 'back', 'left', 'right'] as const;

/**
 * Per-side click-rail toggle. Each wall is independent — users can ship
 * a one-sided "hinge" lid (only front/back), a label-friendly symmetric
 * pair (left/right only), or any other combination. All four false ⇒
 * friction-fit lid (no snap engagement at all).
 */
export interface LidClickRails {
  readonly front: boolean;
  readonly back: boolean;
  readonly left: boolean;
  readonly right: boolean;
}

/**
 * Grip-relief mode — how material is removed at the lid/bin seam so the lid
 * can be got off again (discussion: a well-fitting click-lock lid has
 * no purchase for a fingernail and came off with a screwdriver).
 *
 * All three remove material from the lid only; `chamfer` and `reveal` treat
 * the seam line, `scallop` cuts a fingertip pocket that also bites into the
 * floor plate's outer edge.
 */
export type LidGripMode = 'none' | 'chamfer' | 'reveal' | 'scallop';

export const LID_GRIP_MODES: readonly LidGripMode[] = [
  'none',
  'chamfer',
  'reveal',
  'scallop',
] as const;

/**
 * Span bounds (mm) for a relief along one wall.
 *
 * Coverage is a percentage so it reads like `clickRailCoverage`, but a rail
 * wants to scale with the wall (more rail = more retention) and a grip does
 * not: 50% of a 6-wide lid is a 126mm trench, and no hand needs that. The
 * clamp keeps the span between "one fingertip" and "a whole hand" whatever
 * the lid measures.
 */
export const LID_GRIP_SPAN_MIN_MM = 15;
export const LID_GRIP_SPAN_MAX_MM = 40;

/** Coverage bounds (%) for {@link LidGripConfig.coverage}. */
export const LID_GRIP_COVERAGE_MIN = 10;
export const LID_GRIP_COVERAGE_MAX = 100;
export const LID_GRIP_COVERAGE_STEP = 5;
export const LID_GRIP_COVERAGE_DEFAULT = 50;

/**
 * Material kept between a relief's inner face and the mating cavity (mm).
 *
 * Three perimeters at 0.4mm. Below this the wall stops being a wall — and the
 * failure is invisible to every cheap assertion, since a lid whose relief has
 * broken through into the cavity is still a closed, watertight surface.
 */
export const LID_GRIP_MIN_WALL_MM = 1.2;

/** Requested (pre-clamp) inward depth per mode, in mm. */
export const LID_GRIP_CHAMFER_MM = 1;
export const LID_GRIP_REVEAL_DEPTH_MM = 1;
export const LID_GRIP_SCALLOP_DEPTH_MM = 1.5;

/** Height of the reveal groove above the seam (mm). */
export const LID_GRIP_REVEAL_HEIGHT_MM = 1.6;
/**
 * How far a scallop ASKS to reach above the seam (mm) when
 * {@link LidGripConfig.heightMm} is left on auto.
 *
 * A request, not a height: the whole skirt above the seam is only `|anchorZ|`
 * tall — about 2.1mm on a default lid, since a lid is a thin cap — so this is
 * clamped by {@link resolveLidGripHeightPlan}. Set generously so lids that are
 * genuinely taller (`extraHeightMm`, a thick floor plate) get the deeper
 * pocket their extra skirt allows.
 */
export const LID_GRIP_SCALLOP_HEIGHT_MM = 4;

/**
 * Bounds for a user-set {@link LidGripConfig.heightMm}.
 *
 * The floor is four layers at 0.2mm; below that a pocket stops reading as a
 * pocket. The ceiling serves the tall lid the request came from: a deep
 * `extraHeightMm` skirt can carry a genuine fingertip pocket, not just a nail
 * catch. Both bounds land on whole layers at the common layer height, since
 * layer adhesion is the thing being traded here.
 */
export const LID_GRIP_HEIGHT_MIN_MM = 0.8;
export const LID_GRIP_HEIGHT_MAX_MM = 10;
export const LID_GRIP_HEIGHT_STEP_MM = 0.2;

/**
 * Solid lid kept above a relief (mm).
 *
 * Two jobs. It stops a scallop on a standard lid reaching past `Z = 0` and
 * notching the top face, turning a grip pocket into a bite out of the outline.
 * And it is the load path: the lid exports rotated 180°, so this skin's layer
 * lines run across the pocket and a thin one peels there rather than breaks.
 * That is the failure the reporter of predicted at the original 0.4mm,
 * which is two layers. Four layers hold. Raising it shortens an already skirt-bound relief
 * on existing designs, which is the intended trade.
 */
export const LID_GRIP_TOP_SKIN_MM = 0.8;

/**
 * How tall the relief ASKS to be (mm): the user's value, or the mode's own
 * request when left on auto.
 *
 * Only the two modes with a height independent of their depth read the stored
 * value; see {@link lidGripHeightAdjustable}. A chamfer's 45° section is sized
 * by whichever of depth and height is scarcer, so it has no height control,
 * and a knob the user cannot see must not move the geometry. Switching scallop
 * → chamfer therefore lands on exactly the chamfer that mode built before this
 * field existed.
 */
export function lidGripRequestedHeightMm(grip: Pick<LidGripConfig, 'mode' | 'heightMm'>): number {
  if (!lidGripHeightAdjustable(grip.mode) || grip.heightMm === null) {
    return lidGripHeightMm(grip.mode);
  }
  return Math.min(Math.max(grip.heightMm, LID_GRIP_HEIGHT_MIN_MM), LID_GRIP_HEIGHT_MAX_MM);
}

/**
 * Whether {@link LidGripConfig.heightMm} means anything in this mode, and so
 * whether the panel offers the control. Shared with the panel so a mode that
 * ignores the field can never be shown a field that does nothing.
 */
export function lidGripHeightAdjustable(mode: LidGripMode): boolean {
  return mode === 'reveal' || mode === 'scallop';
}

/**
 * The resolved height of a grip relief, what bounded it, and what it leaves
 * behind. Same contract as {@link LidGripDepthPlan}: the geometry silently
 * takes less than was asked for, and the panel needs enough to say why.
 */
export interface LidGripHeightPlan {
  /** What the geometry actually cuts above the seam. */
  readonly heightMm: number;
  readonly requestedMm: number;
  /** Whole skirt above the seam: the budget `heightMm` is drawn from. */
  readonly skirtMm: number;
  /** Solid lid left above the relief. Never below {@link LID_GRIP_TOP_SKIN_MM}. */
  readonly skinMm: number;
  readonly clamped: boolean;
  /**
   * `skirt`: the lid is not tall enough; a taller lid buys more.
   * `depth`: a chamfer's 45° section ran out of depth first, which the depth
   *          clamp's own hint already explains.
   */
  readonly limitedBy: 'skirt' | 'depth' | null;
}

/**
 * Resolve how tall a grip relief may cut, and how much lid that leaves above
 * it.
 *
 * `anchorZ` is the seam plane in lid-local Z (negative, from
 * {@link lidAnchorZ}); the lid's top face is Z = 0. `depthMm` is the resolved
 * cut depth ({@link resolveLidGripDepth}), which a chamfer's height is tied
 * to. Folding that in here rather than at the cutter keeps the panel's readout
 * describing the geometry that is actually built.
 *
 * Shared with the panel so the readout and the geometry cannot disagree.
 */
export function resolveLidGripHeightPlan(
  grip: Pick<LidGripConfig, 'mode' | 'heightMm'>,
  anchorZ: number,
  depthMm: number
): LidGripHeightPlan {
  const skirtMm = Math.max(-anchorZ, 0);
  const available = Math.max(skirtMm - LID_GRIP_TOP_SKIN_MM, 0);
  const requestedMm = lidGripRequestedHeightMm(grip);
  const fitsSkirt = Math.min(requestedMm, available);
  // A 45° wedge's two legs are equal, so a chamfer is sized by whichever of
  // depth and height is scarcer.
  const heightMm = grip.mode === 'chamfer' ? Math.min(fitsSkirt, depthMm) : fitsSkirt;

  return {
    heightMm,
    requestedMm,
    skirtMm,
    skinMm: Math.max(skirtMm - heightMm, 0),
    clamped: heightMm < requestedMm,
    limitedBy: fitsSkirt < requestedMm ? 'skirt' : heightMm < requestedMm ? 'depth' : null,
  };
}

/** Below this effective depth a relief is not worth generating (mm). */
export const LID_GRIP_MIN_USEFUL_DEPTH_MM = 0.4;

/**
 * Per-side relief toggles. Structurally identical to {@link LidClickRails} and
 * indexed by the same {@link LidRailSide}, so a side that carries both is
 * directly comparable when the rail has to be split around the relief.
 */
export interface LidGripSides {
  readonly front: boolean;
  readonly back: boolean;
  readonly left: boolean;
  readonly right: boolean;
}

/** Grip relief configuration. Nested on {@link LidConfig}. */
export interface LidGripConfig {
  /** `'none'` disables the feature entirely — the default, so a saved design
   *  from before this existed regenerates byte-identically. */
  readonly mode: LidGripMode;
  /** Which walls carry the relief. Ignored when `mode` is `'none'`. */
  readonly sides: LidGripSides;
  /** Percentage of each wall's straight run, centered, then clamped to
   *  [{@link LID_GRIP_SPAN_MIN_MM}, {@link LID_GRIP_SPAN_MAX_MM}]. */
  readonly coverage: number;
  /**
   * How far the relief reaches above the seam (mm), or `null` for the mode's
   * own request (4mm for a scallop, 1.6mm for a shadow line).
   *
   * `null` rather than a number so a saved design carries no opinion until the
   * user forms one, and so switching modes tracks the mode rather than
   * stranding a value the new mode never asked for. Always a REQUEST:
   * {@link resolveLidGripHeightPlan} still clamps it against the skirt, and a
   * chamfer ignores it entirely.
   *
   * The knob exists because the auto height is generous by design and the lid
   * prints upside down: on a tall lid a 4mm scallop leaves the material above
   * it thin enough to peel along a layer line.
   */
  readonly heightMm: number | null;
  /**
   * Also dip the BIN's stacking lip to full lip height across the relief span,
   * so a finger gets under the lid rather than only against it.
   *
   * Placement is inherited from the fields above rather than configured
   * separately: a dip that does not line up with the lid's own relief is a
   * wasted pair of prints. Off by default — this changes bin geometry, and the
   * lip it removes is what an upper bin registers against when stacked.
   */
  readonly binDip: boolean;
}

/** Click-lock lid configuration. Stored as a sub-object on `BinParams`. */
export interface LidConfig {
  /** Master toggle. When false, no lid is generated regardless of other fields. */
  readonly enabled: boolean;
  /**
   * Retention mechanism. Exactly one of friction/clickRails/
   * magnetic. `clickRails` reads the per-side {@link clickRails} object and
   * `clickRailCoverage`; `magnetic` reads {@link retentionMagnet}; `friction`
   * uses neither. The worker forces the click rails off unless this is
   * `'clickRails'`, so switching modes preserves the per-side selection
   * without generating it.
   *
   * Migration: legacy designs (pre-attachment) derive this from their rails —
   * any side `true` → `'clickRails'`, otherwise `'friction'`.
   */
  readonly attachment: LidAttachment;
  /** Include Gridfinity stack-grid pattern on top of lid (other bins stack on it). */
  readonly stackableTop: boolean;
  /**
   * Cut ONE pocket spanning the whole footprint instead of one per grid cell
   * — a perimeter stacking lip, no interior grid ridges. Requires
   * `stackableTop`. Same baseplate-spec taper outside, so an upper bin still
   * seats; it just locates on the outer lip rather than cell-by-cell.
   *
   * NB: unrelated to `base.stackingLip`, which is the BIN's own top-rim lip.
   */
  readonly stackLipOnly: boolean;
  /** Include magnet holes in the lid (uses bin's BaseConfig magnetDiameter).
   *  Requires `stackableTop`: pockets only do something when a bin can
   *  stack on the lid above them. */
  readonly magnetHoles: boolean;
  /**
   * Print the stack-grid baseplate as a SEPARATE companion piece instead of
   * fusing it onto the lid's top. Requires `stackableTop` — the baseplate IS
   * the stack grid, so it only exists when a stackable top is enabled.
   *
   * Why split: on export the lid rotates 180° (floor down) so its mating
   * cavity/rails print support-free — but that same rotation flips a fused
   * stack grid pockets-down onto the bed, a mess of overhangs. Split, the
   * baseplate prints flat (pockets up, glue-face down) and the user glues it
   * onto the lid's flat top. The glue face is the slab's flat Z=0 bottom and
   * its outline matches the lid footprint, so edges seat flush.
   */
  readonly separateStackPlate: boolean;
  /**
   * Per-side click-rail engagement. Each wall is independent. When all
   * four are `false`, the lid is friction-fit only (mating cavity wraps
   * the lip, no positive snap). When some are `false` the lid clicks
   * asymmetrically — useful for hinged-feel removal or for designs
   * where one wall has cutouts/labels that conflict with a rail.
   * `clickRailCoverage` applies to whichever sides are enabled.
   *
   * Migration: legacy `boolean` values get expanded by `migrateParams`:
   * `true` → all four sides true, `false` → all four false.
   */
  readonly clickRails: LidClickRails;
  /**
   * Click-rail coverage as a percentage of each wall's edge length (50–100).
   * Rails are always centered on their wall; lower values shorten them
   * symmetrically to save filament. Use a value from
   * `LID_CLICK_RAIL_COVERAGE_OPTIONS`. Only affects sides where
   * `clickRails[side]` is `true`.
   */
  readonly clickRailCoverage: number;
  /**
   * Extra internal cavity depth (mm) added ABOVE the default one-grid-unit
   * lid, so contents that stick up out of a short bin are enclosed when the
   * lid is on ( — e.g. a toothpick holder). `0` reproduces the
   * standard lid exactly. Clamped to
   * [{@link LID_EXTRA_HEIGHT_MIN_MM}, {@link LID_EXTRA_HEIGHT_MAX_MM}].
   * The lip-mating shell and click rails stay at the bottom of the cavity;
   * this only lengthens the plain wall above the lip.
   */
  readonly extraHeightMm: number;
  /**
   * Lid height in whole height units. When set, `extraHeightMm` is derived
   * from it so the lid's top (its stack grid's top, when it has one) stands
   * exactly this many units above the bin's stacking-lip top: level with the
   * rim of a bin that many units taller. The store re-derives it after every
   * edit and `paramMigration` on every load, so `extraHeightMm` stays the one
   * field geometry reads. Absent means the millimetre knob is authoritative.
   */
  readonly heightUnits?: number;
  /**
   * Floor plate thickness (mm) — the solid slab between the lid's top face
   * and its mating cavity. A FLOOR, not a cap: magnet pockets
   * and a tray recess still raise the plate above this when they need more
   * material (see {@link resolveLidPlateThickness}). Nothing mates with this
   * surface, so
   * raising it only trades filament for stiffness and opacity.
   */
  readonly topThicknessMm: number;
  /**
   * Dedicated retention-magnet dimensions used only when
   * {@link attachment} === `'magnetic'`. Independent of the bin's `base`
   * magnet so the lid and feet can take different discs.
   */
  readonly retentionMagnet: LidMagnetConfig;
  /**
   * Optional shelled tray recess on the top face. Only takes effect when the
   * lid is not stackable (a stack grid owns the top surface otherwise).
   */
  readonly tray: LidTrayConfig;
  /**
   * Grip relief at the lid/bin seam (discussion). Opt-in; see
   * {@link LidGripConfig}.
   */
  readonly grip: LidGripConfig;
  /**
   * Carve the lid's seating envelope out of the bin's interior.
   *
   * The top of the cavity's perimeter belongs to the lid: a seated rail hangs
   * 3.05mm below the wall top and reaches inboard of the inner wall face. With
   * this on, that ring is cut from the interior as the last operation on the
   * bin, so dividers, label shelves and scoop arcs step aside by construction
   * and the rails run unbroken. With it off, the rails notch around each
   * feature instead — correct, but it costs snap on a dense grid.
   *
   * `true` for new designs, and `migrateParams` backfills `false` when the
   * field is absent so every design published before it regenerates
   * byte-identically. Deliberately unlike the default-off treatment and
   * Got: those were features, and this is the resolution of a defect.
   */
  readonly relieveInterior: boolean;
  /**
   * Fill the lid's hollow with a plug flush with its mating edge — the skirt
   * bottom, or the magnet bosses' face — just above the divider tops, so small
   * parts stay in their compartment with the lid on. Friction and magnetic
   * lids only; read it through {@link lidHasFill}.
   *
   * Changes the BIN as well: a filled lid's bin skips the interior relief ring, whose
   * notches at every divider end would otherwise leave a passage along the walls.
   *
   * ABSENT when off, for the fingerprint reason {@link slide} documents.
   */
  readonly fill?: true;
  /**
   * Sliding-lid geometry. Read only when {@link attachment} is `'slide'`, so
   * switching modes preserves it exactly as the per-side `clickRails` selection
   * and the `retentionMagnet` dimensions are preserved.
   *
   * ABSENT rather than defaulted when it carries no opinion, and `migrateParams`
   * collapses a default-valued object back to absent — the same treatment
   * `cutouts` gets, for the same reason. `communityParamsFingerprint` hashes the
   * whole params object and keys both the duplicate guard and the moderation
   * tombstone, so a field that were always present would
   * re-hash every design already published and stop old takedowns matching a
   * re-publish. Read it through {@link resolveLidSlide}.
   */
  readonly slide?: LidSlideConfig;
  /**
   * Hinge geometry. Read only when {@link attachment} is `'hinge'`, so
   * switching modes preserves it exactly as `slide` and `retentionMagnet` are
   * preserved.
   *
   * ABSENT rather than defaulted when it carries no opinion, and
   * `migrateParams` collapses a default-valued object back to absent — the
   * same treatment `slide` gets, for the same reason:
   * `communityParamsFingerprint` hashes the whole params object and keys the
   * moderation tombstone, so an always-present field would re-hash every
   * design already published). Read it through {@link resolveLidHinge}.
   */
  readonly hinge?: LidHingeConfig;
  readonly mateClearanceMm?: number;
  /**
   * Shapes cut clean through the lid's plate — a dispensing slot, a vent, a
   * pass-through for a cable. The same {@link Cutout} the interior uses, so the
   * pen tool, the pathfinder group ops, clearance and the entry chamfer all apply
   * unchanged; `lidCutoutBuilder` documents what the HOST overrides on each shape,
   * and `lidCutoutPlan` owns the frame they are measured in.
   *
   * ABSENT rather than `[]` when there are none, and `migrateParams` collapses an
   * empty array back to absent. `communityParamsFingerprint` hashes the whole
   * params object and keys both the duplicate guard and the moderation tombstone,
   * so a field that is always present would re-hash every design already published
   * and stop old takedowns matching a re-publish. Same reason `migrateSurfaceText`
   * collapses empty text to `undefined`.
   */
  readonly cutouts?: Cutout[];
}

/**
 * Default lid config: disabled. Sensible first-enable values:
 * - `clickRailCoverage: 50` — half-length rails save filament without
 *   sacrificing the click-lock function (rails are centered on each wall).
 * - `stackableTop: false` — keeps the lid's print-ready orientation
 *   (`exportLid` rotates 180° around X so the floor sits on the bed) free
 *   of features that fight that rotation; users opt in if they need
 *   stackability.
 */
export const DEFAULT_LID_CONFIG: LidConfig = {
  enabled: false,
  // `clickRails` preserves the historical default behavior (all four rails on)
  // so enabling a lid without touching the mode still clicks shut.
  attachment: 'clickRails',
  stackableTop: false,
  // Off: older designs keep the full per-cell grid.
  stackLipOnly: false,
  magnetHoles: false,
  separateStackPlate: false,
  clickRails: { front: true, back: true, left: true, right: true },
  clickRailCoverage: 50,
  extraHeightMm: 0,
  // Baseline, so every older design regenerates byte-identically.
  topThicknessMm: LID_TOP_THICKNESS_BASE,
  retentionMagnet: {
    diameter: LID_MAGNET_DIAMETER_DEFAULT_MM,
    clearance: LID_MAGNET_CLEARANCE_DEFAULT_MM,
    depth: LID_MAGNET_DEPTH_DEFAULT_MM,
    edgeMagnets: LID_MAGNET_EDGE_COUNT_DEFAULT,
  },
  tray: {
    enabled: false,
    depthMm: LID_TRAY_DEPTH_DEFAULT_MM,
    wallMm: LID_TRAY_WALL_DEFAULT_MM,
  },
  // Off, so every older design regenerates byte-identically. The values
  // below are what a user gets on first enable: a scallop on the two long
  // walls is the arrangement the reporter asked for, and the one that most
  // obviously solves "I had to use a screwdriver".
  grip: {
    mode: 'none',
    sides: { front: true, back: true, left: false, right: false },
    coverage: LID_GRIP_COVERAGE_DEFAULT,
    heightMm: null,
    binDip: false,
  },
  // On, so a new design gets a lid that seats. `migrateParams` turns it off for
  // designs that predate it — see the field's own note.
  relieveInterior: true,
} as const;

/**
 * Extra clearance baked into the anchor calculation to compensate for
 * first-layer squish (mm).
 */
export const LID_EXTRA_HEIGHT = 0.2;

/**
 * The least height unit plus extra height (mm) that holds a lid together: the
 * lip's peak then stays below the plate, also once the loosest plug has settled.
 * One value for every attachment and fit, so a placed design's height does not
 * depend on settings that its registry entry does not record.
 */
export const LID_MIN_DEPTH_MM =
  GRIDFINITY_SPEC.LIP_HEIGHT -
  LID_EXTRA_HEIGHT +
  LID_TOP_THICKNESS_BASE +
  Math.SQRT2 * (2 * LID_FIT_CLEARANCE + LID_MAGNETIC_EXTRA_CLEARANCE + LID_MATE_CLEARANCE_MAX_MM);

/**
 * Anchor Z in lid-local coords — where the lid's mating cavity opens up to
 * receive the bin's stacking lip when the lid is snapped on.
 *
 * Lives here rather than in the worker's `lidConstants` so the main thread can
 * use it too: the worker module pulls in brepjs/WASM and isn't importable from
 * the UI. Both the worker and the preview mirror re-export this, so there is
 * one formula rather than the two hand-synced copies this replaces.
 *
 * @param heightUnitMm Gridfinity height unit (default 7mm — base lid height)
 * @param fitClearance Per-side clearance for the chosen fit
 * @param extraCavityMm Added cavity depth — `resolveLidCavityExtraMm`, which
 *   folds in both the `extraHeightMm` knob and floor-plate growth
 */
export function lidAnchorZ(
  heightUnitMm: number,
  fitClearance: number,
  extraCavityMm: number = 0
): number {
  return (
    -(heightUnitMm + extraCavityMm) -
    LID_EXTRA_HEIGHT +
    GRIDFINITY_SPEC.LIP_HEIGHT +
    Math.SQRT2 * fitClearance * 2
  );
}

/** Bottom of the mating wall in lid-local Z — below this the click rails take over. */
export function lidWallBottomZ(
  heightUnitMm: number,
  fitClearance: number,
  extraCavityMm: number = 0
): number {
  return (
    lidAnchorZ(heightUnitMm, fitClearance, extraCavityMm) -
    GRIDFINITY_SPEC.LIP_BIG_TAPER -
    GRIDFINITY_SPEC.LIP_VERTICAL_PART
  );
}

/**
 * The click rail's cross-section, and why it is solved rather than tabulated.
 *
 * A snap-fit lid holds because a nub on the rail sits UNDER the stacking lip's
 * angled support: lifting the lid drives the nub into that face, and the rail
 * has to flex inboard to let go. All of that is positional — the nub must be
 * radially proud of the lip's throat, vertically below it, and clear of the lip
 * everywhere on the way down. A tabulated cross-section states none of those,
 * which is how the old one came to sit 0.25-0.6mm INSIDE the lip along its
 * whole length: a solid press fit that could not seat, while every check stayed
 * green because each scored the rail against the fit clearance instead of
 * against where the lip actually is.
 *
 * So the profile is solved from the lip's own spec, in BIN-relative terms — `u`
 * inboard from the bin's outer wall face, `z` from its wall top. The lip's inner
 * boundary there (see `boxTopShape.ts`) is
 *
 *   z in [0.7, 2.5]     u = 1.9                (vertical part)
 *   z in [0, 0.7]       u = 1.9 + (0.7 - z)    (small taper)
 *   z in [-1.2, 0]      u = 2.6                (the throat)
 *   z in [-2.6, -1.2]   u = 2.6 + (z + 1.2)    (the 45 degree support)
 *
 * which is a funnel with exactly ONE undercut: the throat at `LIP_TAPER_WIDTH`,
 * below which the cavity opens back out at 45 degrees until it dies into the
 * bin's own cavity face. That pocket is the only feature on a stock bin a lid
 * can hook, and {@link clickRailProfile} aims the nub into it.
 *
 * The rail's top face lands at `z = LIP_SMALL_TAPER` on every bin, which is what
 * lets a fixed profile be stated in bin terms at all: seating maps the lid's
 * `anchorZ` onto the lip top, so `z(wallBottomZ)` reduces to
 * `LIP_HEIGHT - LIP_BIG_TAPER - LIP_VERTICAL_PART` and the height unit, the
 * extra cavity and the `Math.SQRT2` clearance term all cancel.
 */

/**
 * Radial engagement (mm): how far the nub reaches back out under the throat,
 * and so how far the rail must flex for the lid to come off.
 *
 * 0.4mm against the 1.85mm mating wall is a firm but openable snap. What caps
 * it is not comfort but the pocket — the support dies into the bin's cavity
 * face, so a bin walled thicker than `LIP_TAPER_WIDTH - CATCH_DEPTH` has less
 * undercut than this asks for, and {@link clickRailProfile} gives back what the
 * bin does not have rather than driving the nub into the wall.
 */
export const LID_CLICK_RAIL_CATCH_DEPTH = 0.4;

/**
 * Floor (mm) under the rail's perpendicular clearance off the lip.
 *
 * The rail takes `mateRelief` like every other face of the plug, so the whole
 * offset path — chamfer, wall, flare, shank, catch — stands the same distance
 * off the lip and the gap reads as one uniform band. This floor only bites
 * where there is no relief to inherit: a polygon or lipless bin, which
 * `resolveLidMateRelief` gives none, and where a rail laid on the lip would be
 * a friction fit the snap has to fight.
 *
 * It buys the uniformity at the cost of engagement. The lid rests
 * `clearance * sqrt(2)` below `anchorZ`, and the catch opens by the same amount
 * as it drops, so seated play is twice the clearance rather than one gap of the
 * designer's choosing. Holding the catch tighter than the rest of the profile
 * was tried and rejected: it makes the nub foul the lip at the layout datum,
 * and buying a firmer snap by breaking the one thing the profile promises is
 * the wrong trade.
 */
export const LID_CLICK_RAIL_MIN_CLEARANCE = 0.1;

/**
 * Inset of the plug's outer face at the mating wall's bottom.
 *
 * The plug IS the lip's profile offset outward by `mateRelief`, measured
 * PERPENDICULAR to each face. That distinction is the whole of it: on a 45
 * degree face an inset applied horizontally leaves only `relief / sqrt(2)`, so
 * the chamfered faces came out 29% tighter than the vertical ones and the
 * clearance was visibly uneven along the profile. Worse, it made the rail's
 * root flare the TIGHTEST face on the plug — 0.106mm against the big taper's
 * 0.150mm — so a descending lid ran out of clearance there first and seated on
 * the click rail's root instead of on its big-taper datum.
 *
 * Offsetting the lip's convex corner at (`LIP_BIG_TAPER`, `LIP_SMALL_TAPER`)
 * moves it diagonally, which is why the plug's vertical face ends
 * `relief * (sqrt(2) - 1)` ABOVE the wall bottom and the outer face is already
 * this much further in by the time it gets there. `buildMatingShell` turns the
 * last stretch into the 45 degree run, and the rail's flare continues the same
 * line below — one unbroken offset of the lip.
 */
export function plugInsetAtWallBottom(mateRelief: number): number {
  return GRIDFINITY_SPEC.LIP_BIG_TAPER + mateRelief * Math.SQRT2;
}

/** Two sections closer than this make a loft fail, so they count as one. */
const PLUG_MIN_RISE_MM = 0.01;

/**
 * The outside of the plug from `bottomZ` up to its vertical face, as
 * `[z, inset]`. A nesting tray's plug is closed by its floor, and magnets can
 * put that floor below the mating wall, where the lip of the bin below stands
 * further in. The plug follows the lip there too.
 */
export function plugProfile(
  wallBottomZ: number,
  mateRelief: number,
  bottomZ: number
): ReadonlyArray<readonly [z: number, inset: number]> {
  const { LIP_BIG_TAPER, LIP_SMALL_TAPER } = GRIDFINITY_SPEC;
  const plugInset = LIP_BIG_TAPER + mateRelief;
  const bendZ = wallBottomZ + plugInsetAtWallBottom(mateRelief) - plugInset;
  const narrowZ = bendZ - LIP_SMALL_TAPER;
  const narrowInset = plugInset + LIP_SMALL_TAPER;
  const face = [bendZ, plugInset] as const;
  if (bottomZ < narrowZ - PLUG_MIN_RISE_MM) {
    return [[bottomZ, narrowInset], [narrowZ, narrowInset], face];
  }
  if (bottomZ > bendZ - PLUG_MIN_RISE_MM) return [[bottomZ, plugInset]];
  return [[bottomZ, Math.min(narrowInset, plugInset + bendZ - bottomZ)], face];
}

/** Below this a nub is a boolean sliver rather than a catch, and the rail is
 *  built as an honest friction fit instead. */
export const LID_CLICK_RAIL_MIN_CATCH = 0.15;

/** Narrowest bottom face (mm) the lead-in ramp may leave on the rail. */
export const LID_CLICK_RAIL_MIN_BOTTOM = 0.4;

/** Inner face of the rail, inside the bin cavity (negative = inboard). */
export const LID_CLICK_RAIL_INNER = -0.8;
/** Top entry chamfer: the rail's apex climbs this far above its own top face,
 *  blending it into the lid's cavity wall. Lives here rather than in the
 *  worker's `lidConstants` because the rail's swept Z band is what a label tab
 *  has to stay clear of, and that check runs on the main thread too. */
export const LID_CLICK_RAIL_TOP_CHAMFER = 0.8;

/**
 * How far a click rail's profile hangs BELOW the mating wall's bottom.
 *
 * Stated, not summed from the current cross-section. Every bin-side keep-out is
 * measured off it — the scoop's ceiling, the divider notches, the label-tab
 * band, `lidKeepoutRing` — so it is a reservation the BIN has already been
 * built around, and re-deriving it would move all of them the next time the
 * rail is reshaped. {@link clickRailProfile} spends the remainder on its
 * lead-in ramp, so a shallower catch buys a gentler ramp, not a shorter rail.
 */
export const LID_CLICK_RAIL_DROP_BELOW_WALL = 3.75;

/** The rail's cross-section in rail-local coordinates (+x outward, drops down
 *  from the rail's own top face). */
export interface ClickRailProfile {
  /**
   * The rail's top outer corner, flush with the plug wall's own outer face.
   *
   * The shank is set back from that face by the shank clearance plus the lip's
   * small taper, and joining the two with a square step leaves a horizontal
   * ledge on the rail's root — a 90 degree overhang printed skirt-down, and a
   * stress riser at exactly the corner the catch levers against. {@link
   * flareDrop} turns it into a 45 degree flare instead.
   */
  readonly flareX: number;
  /**
   * Drop from the rail's top face to where the flare meets the shank. Equal to
   * `flareX - shankX` by construction, which is what makes the flare 45
   * degrees — and so parallel to the lip's small taper, which it faces.
   */
  readonly flareDrop: number;
  /** Outer face of the shank, which clears the lip the whole way down. */
  readonly shankX: number;
  /** Outer face of the nub — the rail's widest point. */
  readonly catchX: number;
  /** Where the lead-in ramp meets the rail's bottom face. */
  readonly leadInX: number;
  /** Drop below the rail's top face at which the catch face starts. */
  readonly catchTopDrop: number;
  /** Drop below the rail's top face at the nub's outer corner. */
  readonly catchBottomDrop: number;
  /** Drop below the rail's top face to the rail's bottom face. */
  readonly bottomDrop: number;
  /** Radial engagement actually achieved; 0 when the bin leaves no pocket. */
  readonly catchDepth: number;
}

/**
 * Solve the rail's cross-section against the lip it has to hook.
 *
 * @param lidCornerR Rail spine's inset from the lid's outer face. That face is
 *   flush with the bin's, so bin-relative `u` converts as `x = lidCornerR - u`.
 * @param binWallThickness The bin's wall. The lip's 45 degree support dies into
 *   the cavity face, so this is how far out the undercut pocket really reaches;
 *   a nub aimed past it would meet wall instead of air.
 * @param mateRelief The plug's own relief, which sets where the wall's outer
 *   face sits and so how far the rail's root has to flare back out to meet it.
 */
export function clickRailProfile(
  lidCornerR: number,
  binWallThickness: number,
  mateRelief: number
): ClickRailProfile {
  const throat = GRIDFINITY_SPEC.LIP_SMALL_TAPER + GRIDFINITY_SPEC.LIP_BIG_TAPER;
  // The shank holds the same perpendicular clearance off the throat that the
  // plug holds everywhere else, so the profile reads as one uniform offset.
  // The floor matters only where there is no relief to inherit — a polygon or
  // lipless bin, which `resolveLidMateRelief` gives none — and there a rail
  // pressing on the throat would be a friction fit the snap has to fight.
  // One clearance for every face of the rail, so the shank, the flare and the
  // catch all stand the same perpendicular distance off the lip that the plug
  // above them does.
  const clearance = Math.max(mateRelief, LID_CLICK_RAIL_MIN_CLEARANCE);
  const shankInset = throat + clearance;
  // Where the plug's outer face has already reached by the wall's bottom.
  const wallInset = plugInsetAtWallBottom(mateRelief);

  // As far out as the catch wants, held off the bin's cavity face by the same
  // clearance the shank keeps off the lip.
  const nubInset = Math.max(
    throat - LID_CLICK_RAIL_CATCH_DEPTH,
    binWallThickness + LID_CLICK_RAIL_MIN_CLEARANCE
  );
  const available = throat - nubInset;
  const catchDepth = available >= LID_CLICK_RAIL_MIN_CATCH ? available : 0;

  // The nub's top face is the lip's support offset by the same `clearance`; at
  // this inset the support sits at z = -(LIP_SUPPORT_DROP + catchDepth), and a
  // perpendicular offset on a 45 degree face costs `clearance * sqrt(2)` of
  // height. Uniform with the rest of the path, which is what makes the gap read
  // as one band rather than pinching at the catch.
  const catchBottomDrop =
    GRIDFINITY_SPEC.LIP_SMALL_TAPER +
    GRIDFINITY_SPEC.LIP_SUPPORT_DROP +
    catchDepth +
    clearance * Math.SQRT2;
  // 45 degrees, matching the support it beds against, so the two meet face to
  // face rather than on a corner.
  const catchTopDrop = catchBottomDrop - (shankInset - (throat - catchDepth));

  // Whatever the reservation has left goes to the lead-in ramp, at 45 degrees
  // until the bottom face would get too narrow to print cleanly.
  const catchX = lidCornerR - (throat - catchDepth);
  const leadInRise = LID_CLICK_RAIL_DROP_BELOW_WALL - catchBottomDrop;

  // The root flare: out to the wall's own face at the rail's top, back to the
  // shank 45 degrees later. Clamped at both ends — a relief wide enough to put
  // the wall inboard of the shank would invert it, and it must not run past the
  // catch face it sits above.
  const shankX = lidCornerR - shankInset;
  const flareDrop = Math.min(Math.max(shankInset - wallInset, 0), catchTopDrop);

  return {
    flareX: shankX + flareDrop,
    flareDrop,
    shankX,
    catchX,
    leadInX: Math.max(catchX - leadInRise, LID_CLICK_RAIL_INNER + LID_CLICK_RAIL_MIN_BOTTOM),
    catchTopDrop,
    catchBottomDrop,
    bottomDrop: LID_CLICK_RAIL_DROP_BELOW_WALL,
    catchDepth,
  };
}

/**
 * The furthest a rail's outer face ever reaches from its spine (mm).
 *
 * The root flare, not the nub: the flare runs out to the plug wall's own face,
 * which is further out than the catch on every relief the lid offers. Taken at
 * zero relief, the widest the wall itself ever sits. Stated rather than solved
 * because the main-thread consumers that need the rail's swept width have no
 * lid to resolve: `labelTabPlan` keeps tab footprints out of it.
 */
export const LID_CLICK_RAIL_MAX_OUT =
  LID_CORNER_RADIUS - LID_FIT_CLEARANCE - GRIDFINITY_SPEC.LIP_BIG_TAPER;

/**
 * How far below the BIN's wall top a seated lid's click rail reaches (mm) —
 * the band inside the bin's mouth that has to stay clear for the rail to drop
 * into (3.05mm).
 *
 * Seating maps the lid's `anchorZ` onto the bin's lip top, so measuring from
 * the wall top means walking down the lip (`LIP_HEIGHT`) and back
 * up through the mating wall's own depth (`lidWallBottomZ`) before adding the
 * rail's drop. Bin-side code needs the number in bin terms, which is why it is
 * resolved here rather than left as the lid-local pieces.
 */
export const LID_CLICK_RAIL_BAND_BELOW_WALL_TOP =
  LID_CLICK_RAIL_DROP_BELOW_WALL +
  GRIDFINITY_SPEC.LIP_BIG_TAPER +
  GRIDFINITY_SPEC.LIP_VERTICAL_PART -
  GRIDFINITY_SPEC.LIP_HEIGHT;

/**
 * The magnet mating plane in LID-LOCAL Z — the boss's downward face, and one
 * {@link LID_MAGNET_SEAT_GAP} above the bin pad's upward face.
 *
 * Whichever of two lower bounds is deeper:
 *
 * 1. The pocket must fit under the floor plate — {@link LID_TOP_THICKNESS_BASE}
 *    of ceiling plus the magnet's own depth. The boss hangs from the cavity
 *    BOTTOM, so `extraCavityMm` lengthens the pillar rather than lifting the
 *    magnet, and a deeper lid still meets the same bin.
 * 2. `lidWallBottomZ` — the bottom of the part's own mating skirt. The bin's pad
 *    is not a free-standing post: it welds into the interior walls, so its
 *    footprint reaches back OUT under that skirt ({@link LID_MAGNET_LIP_CLEARANCE}
 *    keeps the BOSS clear of the LIP, a different pair of parts further out). A
 *    pad topping out above the skirt bottom meets it across that whole outboard
 *    band however well the magnets line up, and the lid props open on its own
 *    corners.
 *
 * On the stock 7mm lid (2) binds by ~3.2mm, so the boss is a pillar reaching
 * down to its own skirt line rather than a stub under the floor plate. The pad
 * then clears the skirt by one seat gap — the same clearance these two parts
 * already hold across the magnets themselves, and the skirt's bottom ring is the
 * LAST layer printed (the lid rotates 180° for print), so nothing squishes into
 * it. With a deep magnet or a short height unit (1) binds instead, and the boss
 * hangs below the skirt, so a magnetic tray stands on the deeper of the two.
 *
 * The bare {@link LID_FIT_CLEARANCE}, never plus {@link resolveLidMateRelief}:
 * the magnetic relief is XY-only, and feeding it here would lift the plane
 * ~0.42mm, eating twice the seat gap it is measured against.
 */
export function lidRetentionInterfaceZ(
  heightUnitMm: number,
  extraCavityMm: number,
  magnetDepth: number
): number {
  const pocketFitZ = -(LID_TOP_THICKNESS_BASE + magnetDepth) - extraCavityMm;
  const skirtBottomZ = lidWallBottomZ(heightUnitMm, LID_FIT_CLEARANCE, extraCavityMm);
  return Math.min(pocketFitZ, skirtBottomZ);
}

/**
 * Where the magnet bosses of a lid or a tray base end, in LID-LOCAL Z: one
 * settle above {@link lidRetentionInterfaceZ}, because a relieved plug drops
 * `mateRelief * √2` past its anchor. A nesting tray is laid out from the bed
 * instead, so its bosses stay on the nominal plane.
 */
export function lidBossFaceZ(joint: {
  readonly heightUnitMm: number;
  readonly cavityExtraMm: number;
  readonly retentionMagnetDepth: number;
  readonly mateRelief: number;
  readonly floorAtBed?: boolean;
}): number {
  const nominalZ = lidRetentionInterfaceZ(
    joint.heightUnitMm,
    joint.cavityExtraMm,
    joint.retentionMagnetDepth
  );
  return joint.floorAtBed ? nominalZ : nominalZ + joint.mateRelief * Math.SQRT2;
}

/**
 * Depth of a tray bin's skirt — how far the mating geometry hangs
 * below its floor, and so how far the whole bin is lifted for Z=0 to stay the
 * absolute bottom.
 *
 * `wallBottomZ` alone is not enough: click rails hang below the mating wall, and
 * omitting them sinks the model under the print bed. Retention bosses normally
 * end on the wall line ({@link lidRetentionInterfaceZ}), but a deep magnet or a
 * short height unit takes them past it, so both callers lift a magnetic tray by
 * the deeper of the two.
 *
 * Shared by the worker's `deriveDimensions` and the preview's `binDimensions`
 * so the two cannot disagree about where a tray's floor is.
 */
export function trayBottomSkirtDepth(
  heightUnitMm: number,
  fitClearance: number,
  extraCavityMm: number,
  hasClickRails: boolean
): number {
  return (
    -lidWallBottomZ(heightUnitMm, fitClearance, extraCavityMm) +
    (hasClickRails ? LID_CLICK_RAIL_DROP_BELOW_WALL : 0)
  );
}

/**
 * Span (mm) a relief occupies on one wall, given that wall's straight run.
 *
 * `usableEdgeMm` is the run between the corner radii — the same quantity
 * `buildClickRails` shortens rails against — so a relief can never wrap a
 * corner. The clamp is applied after the percentage, then re-clamped to the
 * run itself so a short wall gets a short relief rather than an overhanging
 * one.
 */
export function resolveLidGripSpanMm(usableEdgeMm: number, coveragePct: number): number {
  const requested = usableEdgeMm * (coveragePct / 100);
  const clamped = Math.min(Math.max(requested, LID_GRIP_SPAN_MIN_MM), LID_GRIP_SPAN_MAX_MM);
  return Math.min(clamped, usableEdgeMm);
}

/** Pre-clamp inward depth (mm) the chosen mode asks for. */
export function lidGripRequestedDepthMm(mode: LidGripMode): number {
  switch (mode) {
    case 'none':
      return 0;
    case 'chamfer':
      return LID_GRIP_CHAMFER_MM;
    case 'reveal':
      return LID_GRIP_REVEAL_DEPTH_MM;
    case 'scallop':
      return LID_GRIP_SCALLOP_DEPTH_MM;
  }
}

/** How far above the seam (mm) the chosen mode reaches. */
export function lidGripHeightMm(mode: LidGripMode): number {
  switch (mode) {
    case 'none':
      return 0;
    case 'chamfer':
      return LID_GRIP_CHAMFER_MM;
    case 'reveal':
      return LID_GRIP_REVEAL_HEIGHT_MM;
    case 'scallop':
      return LID_GRIP_SCALLOP_HEIGHT_MM;
  }
}

/**
 * The resolved depth of a grip relief and why it is what it is.
 *
 * `depthMm` is what the geometry actually cuts. It is silently reduced from
 * `requestedDepthMm` whenever a variant leaves less material than the mode
 * asks for, because the alternative — refusing to generate — makes legal lid
 * configurations unreachable for a reason the user did not choose. The panel
 * reads `clamped`/`limitedBy` to say so rather than leaving a shallow relief
 * looking like a defect.
 */
export interface LidGripDepthPlan {
  readonly depthMm: number;
  readonly requestedDepthMm: number;
  readonly clamped: boolean;
  /** What bound the depth, when clamped. `null` when the mode got what it asked for. */
  readonly limitedBy: 'cavity' | 'trayWall' | 'edgeMagnet' | null;
  /** True when nothing useful survives the clamp and the relief is dropped. */
  readonly suppressed: boolean;
}

interface GripDepthBudget {
  readonly limit: number;
  readonly by: Exclude<LidGripDepthPlan['limitedBy'], null>;
}

/**
 * Resolve how deep a grip relief may cut on this design.
 *
 * Three independent budgets, each the distance from the lid's outer face to
 * something the relief must not reach, less {@link LID_GRIP_MIN_WALL_MM}:
 *
 * - `cavity`   — the mating cavity, at `LID_CORNER_RADIUS - fitClearance`.
 *   Always binding; breaching it opens the lid into its own lip pocket.
 * - `trayWall` — a tray recess is inset from the outer face by `tray.wallMm`,
 *   and a scallop cutting the plate edge would open the tray's side.
 * - `edgeMagnet` — a magnetic lid's mid-span edge bosses sit
 *   {@link retentionBossGap} inboard of the footprint edge, which is
 *   exactly where a centered relief cuts. Corner bosses are not a factor: a
 *   relief never reaches a corner.
 */
export function resolveLidGripDepth(params: LidGeometrySource): LidGripDepthPlan {
  const mode = params.lid.grip.mode;
  const requestedDepthMm = lidGripRequestedDepthMm(mode);
  if (mode === 'none') {
    return { depthMm: 0, requestedDepthMm: 0, clamped: false, limitedBy: null, suppressed: true };
  }

  const budgets: GripDepthBudget[] = [
    {
      limit: LID_CORNER_RADIUS - LID_FIT_CLEARANCE - LID_GRIP_MIN_WALL_MM,
      by: 'cavity',
    },
  ];
  if (params.lid.tray.enabled && !params.lid.stackableTop) {
    budgets.push({ limit: params.lid.tray.wallMm - LID_GRIP_MIN_WALL_MM, by: 'trayWall' });
  }
  if (params.lid.attachment === 'magnetic' && params.lid.retentionMagnet.edgeMagnets > 0) {
    budgets.push({
      limit: retentionBossGap(params.lid.retentionMagnet.clearance) - LID_GRIP_MIN_WALL_MM,
      by: 'edgeMagnet',
    });
  }

  const tightest = budgets.reduce((a, b) => (b.limit < a.limit ? b : a));
  const depthMm = Math.max(Math.min(requestedDepthMm, tightest.limit), 0);
  const clamped = depthMm < requestedDepthMm;

  return {
    depthMm,
    requestedDepthMm,
    clamped,
    limitedBy: clamped ? tightest.by : null,
    suppressed: depthMm < LID_GRIP_MIN_USEFUL_DEPTH_MM,
  };
}

/**
 * Whether a mode can be built on this design.
 *
 * Only one combination is impossible: a `reveal` steps the lid's outer face
 * inward, and that face is what a bin stacked on the lid registers against.
 * `chamfer` and `scallop` cut above the seam without moving the registration
 * surface, so they compose with a stackable top freely.
 *
 * The server mirrors this rule in `api/_lib/designerValidation.ts`; a synced
 * design that violated it would be rejected there, so the UI must not offer it
 * and the geometry must not build it.
 */
export function lidGripModeAllowed(params: LidGeometrySource, mode: LidGripMode): boolean {
  if (mode !== 'reveal') return true;
  return !params.lid.stackableTop && !params.lid.separateStackPlate;
}

/**
 * Whether any wall carries the relief. Shared with the panel, which has to
 * warn about "no walls selected" before the depth clamp gets a say.
 */
export function hasAnyLidGripSide(sides: LidGripSides): boolean {
  return LID_RAIL_SIDES.some((side) => sides[side]);
}

/**
 * Whether the lid carries a fill plug and the bin keeps its
 * divider ends whole. Click rails are excluded because they need the relief
 * ring; a slide or hinge lid has no cavity to fill or would sweep the plug
 * through the dividers.
 */
export function lidHasFill(params: LidGeometrySource): boolean {
  const { lid } = params;
  return (
    lid.enabled &&
    lid.fill === true &&
    attachmentTakesFill(lid.attachment) &&
    params.base.stackingLip
  );
}

export function attachmentTakesFill(attachment: LidAttachment): boolean {
  return attachment === 'friction' || attachment === 'magnetic';
}

/**
 * The fill plug's underside in lid-local Z, or null without a plug: flush with
 * the magnet bosses' face on a magnetic lid, the skirt's bottom otherwise. The
 * seated lid drops `mateRelief * √2` below its anchor, so the plane is taken one
 * settle high, as `lidBossFaceZ` takes the bosses.
 */
export function lidFillBottomZ(params: LidGeometrySource): number | null {
  if (!lidHasFill(params)) return null;
  const { heightUnitMm } = params;
  const cavityExtra = resolveLidCavityExtraMm(params);
  // The worker's `retentionMagnets`, narrowed by `lidHasFill`: no hinge catch,
  // and a lipless bin never reaches here.
  const edgeZ =
    params.lid.attachment === 'magnetic' && !isPartialMask(params.cellMask)
      ? lidRetentionInterfaceZ(heightUnitMm, cavityExtra, params.lid.retentionMagnet.depth)
      : lidWallBottomZ(heightUnitMm, LID_FIT_CLEARANCE, cavityExtra);
  return edgeZ + resolveLidMateRelief(params) * Math.SQRT2;
}

/** Whether this design generates any grip relief at all. */
export function hasLidGrip(params: LidGeometrySource): boolean {
  // A grip relief treats the seam between a lid's skirt and the bin's rim. A
  // sliding plate has neither, and the dedicated pull is what gives a finger
  // somewhere to go — so the stored mode is preserved but never built.
  if (isSlideLid(params.lid)) return false;
  const { mode, sides } = params.lid.grip;
  return (
    mode !== 'none' &&
    lidGripModeAllowed(params, mode) &&
    hasAnyLidGripSide(sides) &&
    !resolveLidGripDepth(params).suppressed
  );
}

/**
 * Whether the bin's stacking lip gets dipped under the relief.
 *
 * Gated on the relief actually existing: a dip on its own would cut a gap in
 * the lip with no lid feature above it to reach through.
 */
export function hasBinLipDip(params: LidGeometrySource): boolean {
  return params.lid.grip.binDip && hasLidGrip(params);
}

/**
 * Whether the dip also interrupts the lid's rails behind the grip.
 *
 * Only a click-rail lid makes that trade. A hinged lid's snap runs through the
 * same rail pass, but it is the lid's only catch and it sits centred on the
 * free edge, exactly where a grip goes: interrupting it would leave the lid
 * held shut by nothing.
 */
export function binDipSplitsRails(params: LidGeometrySource): boolean {
  return params.lid.attachment === 'clickRails' && hasBinLipDip(params);
}

/**
 * Vertical gap (mm) between the lid boss's magnet face and the bin pad's, when
 * seated. Keeps the corner posts from bottoming out and lifting the lid off its
 * lip; the magnets pull across it. Mirrored by the worker's `lidConstants`.
 */
export const LID_MAGNET_SEAT_GAP = 0.2;
