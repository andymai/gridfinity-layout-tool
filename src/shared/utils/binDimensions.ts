/**
 * Canonical bin-dimension derivations.
 *
 * Every UI, validator, and overlay that needs `outerW`, `innerW`, `totalH`,
 * `wallHeight`, or `floorZ` derives them through this helper instead of
 * re-deriving from `GRIDFINITY.GRID_SIZE` directly. That keeps the editor,
 * the ghost overlays, the validator, and the BREP generator in lockstep
 * when the user changes `params.gridUnitMm` / `params.heightUnitMm` via
 * Physical Units.
 *
 * The mesh generator's reference derivation lives in
 * `splitBinBuilder.ts` (`floorZ = isFlat ? 0 : SOCKET_HEIGHT`) — this
 * helper mirrors that contract so previews and validators don't drift.
 */

import { pullTabWallInset } from '@/shared/utils/pullTabPlan';
import {
  GRIDFINITY_SPEC as GRIDFINITY,
  baseWallHeight,
  socketHeightMm,
} from '@/shared/printSettings/gridfinityGeometry';
import {
  DEFAULT_FEET_MODE,
  hasDetachableFeet,
  isSocketlessBase,
  DEFAULT_LID_CONFIG,
  resolveTrayBottomConfig,
  LID_FIT_CLEARANCE,
  resolveLidCavityExtraMm,
  resolveLidMateRelief,
  trayBottomSkirtDepth,
  lidBossFaceZ,
} from '@/shared/types/bin';
import type {
  BaseConfig,
  BinParams,
  LidConfig,
  OverhangConfig,
  TrayBottomConfig,
} from '@/shared/types/bin';
import { isPartialMask } from '@/shared/utils/cellMask';
import type { CellMask } from '@/shared/utils/cellMask';
import { resolveOverhang } from '@/shared/utils/overhang';
import { resolveDetachableFeet } from '@/shared/utils/detachableFeetPlan';

export interface BinDimensions {
  /** Outer bin width in mm (XY footprint, includes tolerance) */
  readonly outerW: number;
  /** Outer bin depth in mm */
  readonly outerD: number;
  /** Interior cavity width in mm (outerW − 2 × wallThickness) */
  readonly innerW: number;
  /** Interior cavity depth in mm */
  readonly innerD: number;
  /** Total bin height in mm (height units × heightUnitMm) */
  readonly totalH: number;
  /**
   * Wall height in mm — the vertical extent of the side walls.
   * For socketed bins this excludes the socket (totalH − its foot depth);
   * for flat-base bins it equals totalH.
   */
  readonly wallHeight: number;
  /**
   * Z of the cavity floor in mm. Matches the generator's coordinate
   * system: socketed bins have their floor at the foot depth above
   * the world origin; flat bins sit on the floor at z=0.
   */
  readonly floorZ: number;
  /** True when params.base.style === 'flat' (no socket profile) */
  readonly isFlat: boolean;
}

/**
 * Derive every dimension that downstream code needs from a `BinParams`.
 *
 * Pure function — safe to call inline in render paths. Callers that need only one field should
 * still call this rather than recomputing, so the math stays canonical.
 */
/** The slice of a base these Z helpers read — narrow so partial callers fit. */
export type BaseFloorSource = Pick<BaseConfig, 'style' | 'trayBottom' | 'feet' | 'lowProfile'>;

/**
 * World Z of the interior floor for a given base — the depth of whatever sits
 * under it. `SOCKET_HEIGHT` for a Gridfinity base, 0 for a flat one, the skirt
 * depth for a tray.
 *
 * Exported because the preview overlays each build their own Z frame from
 * store scalars rather than calling {@link binDimensions}; sharing this keeps
 * the ghosts on the same plane as the mesh.
 */
export function baseFloorZ(
  base: BaseFloorSource,
  heightUnitMm: number,
  lid: LidConfig,
  cellMask?: CellMask
): number {
  if (base.style === 'flat') return 0;
  // Detachable feet take the socket out of the BODY, so the mesh puts its floor
  // on Z=0 exactly as a flat base does. Reading SOCKET_HEIGHT here would put
  // every overlay that builds its own frame from this - the lid, the tray, and
  // all six ghosts - 5mm above the geometry they annotate.
  if (hasDetachableFeet(base)) return 0;
  const skirt = trayFloorZ(base, heightUnitMm, lid, cellMask);
  return skirt ?? socketHeightMm(base.lowProfile);
}

/**
 * The joint under a lid-compatible base, for a `tray` already through
 * `resolveTrayBottomConfig`. `bossFaceZ` is where the bosses of a magnetic one
 * end, below the body's floor at Z=0.
 *
 * The TRAY's own attachment, not the top lid's. `resolveLidCavityExtraMm`
 * branches on it: a sliding lid has no cavity, so it answers 0, and a tray bin's
 * skirt would collapse the moment its owner chose a sliding lid for the TOP.
 * `trayBottomInputs` scopes it the same way on the worker side.
 */
export function trayJoint(
  tray: TrayBottomConfig,
  heightUnitMm: number
): { readonly cavityExtraMm: number; readonly bossFaceZ: number } {
  const joint = {
    lid: {
      ...DEFAULT_LID_CONFIG,
      attachment: tray.attachment,
      extraHeightMm: tray.extraHeightMm,
      retentionMagnet: tray.retentionMagnet,
    },
    base: { stackingLip: true, magnetDepth: 0 },
    heightUnitMm,
  };
  const cavityExtraMm = resolveLidCavityExtraMm(joint);
  const bossFaceZ = lidBossFaceZ({
    heightUnitMm,
    cavityExtraMm,
    retentionMagnetDepth: tray.retentionMagnet.depth,
    mateRelief: resolveLidMateRelief(joint),
    floorAtBed: tray.floorAtBed,
  });
  return { cavityExtraMm, bossFaceZ };
}

/**
 * Skirt depth of a tray bin, or null when the base is not a tray. Uses the same
 * shared formula the worker's `deriveDimensions` does, so the preview and the
 * mesh cannot disagree about where a tray's floor is.
 */
function trayFloorZ(
  base: BaseFloorSource,
  heightUnitMm: number,
  lid: LidConfig,
  cellMask?: CellMask
): number | null {
  if (base.style !== 'lid') return null;
  const trayBottom = resolveTrayBottomConfig(base.trayBottom, lid.retentionMagnet);
  const rails = trayBottom.clickRails;
  const { cavityExtraMm, bossFaceZ } = trayJoint(trayBottom, heightUnitMm);
  const skirt = trayBottomSkirtDepth(
    heightUnitMm,
    LID_FIT_CLEARANCE,
    cavityExtraMm,
    trayBottom.attachment === 'clickRails' &&
      (rails.front || rails.back || rails.left || rails.right)
  );
  if (trayBottom.attachment !== 'magnetic' || isPartialMask(cellMask)) return skirt;
  return Math.max(skirt, -bossFaceZ);
}

export function binDimensions(params: BinParams): BinDimensions {
  // Y axis uses gridUnitMmY when set (non-square grid); otherwise it equals the
  // X pitch, so square bins are unchanged.
  const gridUnitMmY = params.gridUnitMmY ?? params.gridUnitMm;
  const outerW = params.width * params.gridUnitMm - GRIDFINITY.TOLERANCE;
  const outerD = params.depth * gridUnitMmY - GRIDFINITY.TOLERANCE;
  const inset = pullTabWallInset(params);
  const innerW = outerW - 2 * params.wallThickness - (inset.left + inset.right);
  const innerD = outerD - 2 * params.wallThickness - (inset.front + inset.back);
  const totalH = params.height * params.heightUnitMm;
  const isFlat = params.base.style === 'flat';
  // Mirrors the worker's `deriveDimensions`. A tray bin is socketless
  // like a flat one, but its floor sits on a lid skirt rather than on the bed,
  // so `floorZ` is that skirt's depth. Everything downstream — the ghost
  // overlays, the cutout and divider editors, the scoop bounds — reads these
  // two numbers, so getting them wrong here misplaces all of them at once.
  const wallHeight = baseWallHeight(params.base, totalH);
  // Detachable feet that place no foot leave the integral socket on the body.
  const floorBase =
    hasDetachableFeet(params.base) && resolveDetachableFeet(params).placements.length === 0
      ? { ...params.base, feet: DEFAULT_FEET_MODE }
      : params.base;
  const floorZ = baseFloorZ(floorBase, params.heightUnitMm, params.lid, params.cellMask);
  return { outerW, outerD, innerW, innerD, totalH, wallHeight, floorZ, isFlat };
}

/**
 * The exterior-wall collar (`extraWallHeightMm`), resolved as `deriveDimensions`
 * resolves it: a base-only bin has no walls to raise, and a stray NaN or
 * negative reads as none.
 */
export function collarHeightMm(
  params: Pick<BinParams, 'extraWallHeightMm'> & {
    readonly base: Pick<BinParams['base'], 'style' | 'tile'>;
  }
): number {
  if (params.base.tile === true && !isSocketlessBase(params.base.style)) return 0;
  const raw = params.extraWallHeightMm ?? 0;
  return Number.isFinite(raw) ? Math.max(0, raw) : 0;
}

/** Per-side mm a full-depth cutout loses to the tapered wall. */
export interface TaperBandSides {
  readonly left: number;
  readonly right: number;
  readonly front: number;
  readonly back: number;
}

export interface CutoutInterior {
  /** Interior cavity width in mm, overhang and pull tab walls folded in. */
  readonly innerW: number;
  /** Interior cavity depth in mm, overhang and pull tab walls folded in. */
  readonly innerD: number;
  /**
   * X shift (mm, +X) of the expanded cavity center inside the outer body when
   * opposite overhang sides differ, or when a pull tab thickens one side wall
   * and not the other. Zero when neither applies. Only
   * model-space consumers (the 3D ghost) need it; the flat 2D cutout editor
   * works in the offset-free `[0, innerW]` in-cavity frame.
   */
  readonly offsetX: number;
  /** Y shift (mm, +Y) of the expanded cavity center. See {@link offsetX}. */
  readonly offsetY: number;
}

/**
 * Interior cavity with any per-side {@link BinParams.overhang} folded in — the
 * floor area cutouts can actually occupy.
 *
 * Overhang grows the bin body outward, so the interior floor grows in lockstep;
 * the cutout coordinate frame runs `[0, innerW] × [0, innerD]` over that
 * expanded floor (cutout `x`/`y` are relative to the expanded interior's
 * bottom-left corner, exactly as the generator places them).
 *
 * Mirrors the generator's derivation in
 * `generation/worker/generators/pipeline/context.ts`: an absent or disabled
 * overhang leaves the interior nominal, overhang is suppressed for polygon
 * masks (the mask defines its own footprint), negative side values clamp to
 * zero, and the asymmetry offset is `(right − left) / 2` / `(back − front) / 2`.
 *
 * Pull tab walls fold in the same way: each wall `pullTabWallInset` thickens
 * shrinks the interior and moves its center away from that wall, so a tab on
 * the left or front alone shifts the offset with no overhang at all.
 */
export function cutoutInterior(params: BinParams): CutoutInterior {
  const { innerW, innerD } = binDimensions(params);
  const cavity = expandInteriorForOverhang(innerW, innerD, params.overhang, params.cellMask);
  const inset = pullTabWallInset(params);
  return {
    ...cavity,
    offsetX: cavity.offsetX - (inset.right - inset.left) / 2,
    offsetY: cavity.offsetY + (inset.front - inset.back) / 2,
  };
}

/**
 * Per-side width, in mm, of the strip along each interior edge that a
 * full-depth cutout gets trimmed out of — or `null` when no taper applies.
 *
 * {@link cutoutInterior} is rim-anchored, which is correct at the fill surface:
 * the wall is full width up there and a shallow pocket really can use the whole
 * frame. Lower down the tapered wall retracts, and the generator clips cutout
 * tools to an envelope holding `wallThickness` at every height, so a pocket
 * reaching the floor loses this much on each flared side.
 *
 * Delegates to the generator's own `resolveOverhang` rather than re-deriving,
 * so the clamp rules (disabled overhang, partial mask, outward-only, taper
 * clamped per side) can't drift from the geometry the clip actually uses.
 */
export function cutoutTaperBand(
  params: Pick<BinParams, 'overhang' | 'cellMask'>
): TaperBandSides | null {
  const { taper } = resolveOverhang(isPartialMask(params.cellMask) ? undefined : params.overhang);
  if (!taper) return null;
  return { left: taper.left, right: taper.right, front: taper.front, back: taper.back };
}

/**
 * Fold overhang into a nominal interior. Lower-level than {@link cutoutInterior}
 * for callers that already hold the nominal `innerW`/`innerD` (e.g. the 3D ghost
 * overlay, which derives them inline). Single source for the overhang math so
 * the editor and the ghost can't drift.
 */
export function expandInteriorForOverhang(
  innerW: number,
  innerD: number,
  overhang: OverhangConfig | undefined,
  cellMask: CellMask | undefined
): CutoutInterior {
  if (!overhang || overhang.enabled === false || isPartialMask(cellMask)) {
    return { innerW, innerD, offsetX: 0, offsetY: 0 };
  }
  const left = Math.max(0, overhang.left);
  const right = Math.max(0, overhang.right);
  const front = Math.max(0, overhang.front);
  const back = Math.max(0, overhang.back);
  return {
    innerW: innerW + left + right,
    innerD: innerD + front + back,
    offsetX: (right - left) / 2,
    offsetY: (back - front) / 2,
  };
}
