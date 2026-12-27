/**
 * What more than one lid joint reads at runtime. `lid.ts` calls the joint files,
 * so a joint imports these from here, and only types from `lid.ts`.
 */

import { GRIDFINITY_SPEC } from '@/shared/printSettings/gridfinityGeometry';
import type { LidConfig, LidGeometrySource } from './lid';

/**
 * Per-side clearance in mm between the lid's mating profile and the bin's
 * stacking lip surface. Single FDM-validated value — no UI knob.
 */
export const LID_FIT_CLEARANCE = 0.25;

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
 * The ceiling only prices print time. Nothing geometric binds it, because
 * {@link resolveLidCavityExtraMm} deepens the anchor by whatever the plate
 * grew, so a thicker plate makes the lid taller instead of filling the cavity
 * the lip has to enter.
 */
export const LID_TOP_THICKNESS_MIN_MM = LID_TOP_THICKNESS_BASE;
export const LID_TOP_THICKNESS_MAX_MM = 10;
export const LID_TOP_THICKNESS_STEP_MM = 0.2;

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

/** The two inputs the hinge axis height depends on. */
export type HingeAxisSource = Pick<LidGeometrySource, 'heightUnitMm'> & {
  readonly lid: Pick<LidConfig, 'extraHeightMm'>;
};

/**
 * The extra height (mm) a lid is built with: the knob's, or more where a short
 * height unit leaves the skirt no room to take the stacking lip under the plate.
 */
export function builtExtraHeightMm(params: HingeAxisSource): number {
  return Math.max(params.lid.extraHeightMm, LID_MIN_DEPTH_MM - params.heightUnitMm);
}
