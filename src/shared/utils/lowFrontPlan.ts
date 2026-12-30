/**
 * The low front: one wall cut down to a short sill, with a level ledge behind
 * it, a steep step, and a slope up to the rim. Everything above that profile
 * goes, so the walls beside it, the dividers and the lip all follow it.
 *
 * Kernel-free, because the worker, the lid gate, the label slots and the text
 * solver must agree about what is left of each wall.
 */

import type { BinParams } from '@/shared/types/bin';
import {
  isEffectiveTile,
  LOW_FRONT_LABEL_MIN_HEIGHT_MM,
  LOW_FRONT_LABEL_PLATES,
  LOW_FRONT_MAX_ANGLE_DEG,
  LOW_FRONT_MAX_HEIGHT_MM,
  LOW_FRONT_MIN_ANGLE_DEG,
  LOW_FRONT_MIN_HEIGHT_MM,
  LOW_FRONT_SIDES,
  TEXT_MAX_LENGTH,
} from '@/shared/types/bin';
import type { LowFrontConfig, LowFrontLabelConfig, LowFrontSide } from '@/shared/types/bin';
import { GRIDFINITY_SPEC } from '@/shared/printSettings/gridfinityGeometry';
import { binDimensions, collarHeightMm, cutoutInterior } from '@/shared/utils/binDimensions';
import {
  effectiveLabelSocketClearance,
  labelPlateWidthMm,
  WALL_LABEL_SLOT_SIDE_MM,
} from '@/shared/constants/labelPlates';
import { isPartialMask } from '@/shared/utils/cellMask';
import { hasTaper, resolveOverhang } from '@/shared/utils/overhang';
import { isLiteFloorOpen, resolveBinFloorMm } from '@/shared/utils/slotMath';

const LEDGE_MM = 8;
/** Ledge left behind the low wall, so the step never starts on top of it. */
const LEDGE_PAST_WALL_MM = 2;
const STEP_RISE_MM = 8;
/** Horizontal travel per mm of rise on the step: about 70 degrees. */
const STEP_LEAN = 0.36;
/** Full-height wall kept in front of the opposite wall, so its lip still carries a bin. */
const BACK_KEEP_MM = 10;
/** Clear shelf between the slope and a label tab. */
const TAB_CLEARANCE_MM = 2;
const LOW_FRONT_LABEL_OPEN_FLOOR_MIN_MM = 14;
/** Wall the front must lose before it reads as an opening. */
const MIN_DROP_MM = 4;

/**
 * What keeps the low front off. Each one has no walls to lower, a footprint
 * with no single front, or separate parts that the slope would run through.
 */
export type LowFrontBlocker =
  | 'customShape'
  | 'solidBin'
  | 'noWalls'
  | 'slide'
  | 'removableDividers'
  | 'tooShort';

/** `d` runs inward from the low wall's outer face, `z` up from the box bottom. */
/** Front left beside a wide plate: with it, 1, 2 and 3 cells take the 1u, 2u and 3u plates. */
const WIDE_PLATE_SIDE_GAP_MM = 5.5;
/** Longest plate that a common 256 mm bed prints straight. */
const WIDE_PLATE_MAX_U = 6;
const WIDE_PLATE_MIN_MM = 12;

export type LowFrontPoint = readonly [d: number, z: number];

export interface LowFrontPlan {
  readonly side: LowFrontSide;
  readonly sillZ: number;
  readonly wallTopZ: number;
  /** Highest material the opening passes through: the lip's top, or the wall's. */
  readonly rimZ: number;
  readonly heightMm: number;
  readonly angleDeg: number;
  /** The bin is too shallow for the stored angle, so the slope is steeper. */
  readonly steepened: boolean;
  readonly ledgeMm: number;
  readonly stepLean: number;
  readonly stepZ: number;
  readonly slopeLean: number;
  /** Outer size of the bin across and along the low wall. */
  readonly spanMm: number;
  readonly widthMm: number;
}

function shapeBlocker(params: BinParams): LowFrontBlocker | null {
  const { base } = params;
  if (isPartialMask(params.cellMask)) return 'customShape';
  if (base.solid) return 'solidBin';
  if (base.spacer || isEffectiveTile(base)) return 'noWalls';
  if (params.slide.enabled) return 'slide';
  if (params.style !== 'standard') return 'removableDividers';
  return null;
}

/** Heights the low wall can take in this bin, or null when no wall is tall enough to lower. */
export function lowFrontHeightRange(params: BinParams): { min: number; max: number } | null {
  const wallTop = binDimensions(params).wallHeight + collarHeightMm(params);
  const max = Math.min(LOW_FRONT_MAX_HEIGHT_MM, wallTop - MIN_DROP_MM - resolveBinFloorMm(params));
  if (max < LOW_FRONT_MIN_HEIGHT_MM) return null;
  const labelMin = lowFrontLabelMinHeightMm(params);
  const holdsLabel =
    params.lowFront?.label !== undefined && max >= labelMin && lowFrontLabelMisfit(params) === null;
  return { min: holdsLabel ? labelMin : LOW_FRONT_MIN_HEIGHT_MM, max };
}

/** Why no plate of the label can stand in this front at any height, or null. */
export function lowFrontLabelMisfit(
  params: BinParams,
  clearanceMm = effectiveLabelSocketClearance(params.nozzleSizeMm, params.label.plateFitOffset)
): 'taper' | 'tooNarrow' | null {
  const { lowFront } = params;
  if (!lowFront?.label) return null;
  if (hasTaper(resolveOverhang(params.overhang))) return 'taper';
  if (lowFront.label.plates === 'wide')
    return widePlateWidthMm(outerWidthMm(params, lowFront.side)) < WIDE_PLATE_MIN_MM
      ? 'tooNarrow'
      : null;
  const alongX = lowFront.side === 'front' || lowFront.side === 'back';
  const pitch = alongX ? params.gridUnitMm : (params.gridUnitMmY ?? params.gridUnitMm);
  const slotMm = labelPlateWidthMm(1) + clearanceMm + 2 * WALL_LABEL_SLOT_SIDE_MM;
  return (alongX ? params.width : params.depth) < 1 || slotMm > pitch ? 'tooNarrow' : null;
}

export const widePlateWidthMm = (frontWidthMm: number): number =>
  Math.min(frontWidthMm - WIDE_PLATE_SIDE_GAP_MM, labelPlateWidthMm(WIDE_PLATE_MAX_U));

function outerWidthMm(params: BinParams, side: LowFrontSide): number {
  const { innerW, innerD } = cutoutInterior(params);
  return (side === 'front' || side === 'back' ? innerW : innerD) + 2 * params.wallThickness;
}

/** An open floor has nothing under the block behind the plate, which then needs its own slope. */
export function lowFrontLabelMinHeightMm(params: BinParams): number {
  return isLiteFloorOpen(params)
    ? LOW_FRONT_LABEL_OPEN_FLOOR_MIN_MM
    : LOW_FRONT_LABEL_MIN_HEIGHT_MM;
}

export function lowFrontBlocker(params: BinParams): LowFrontBlocker | null {
  return shapeBlocker(params) ?? (lowFrontHeightRange(params) ? null : 'tooShort');
}

/** Wall that a label tab opposite the low front needs in front of it to stay whole. */
function farTabReachMm(params: BinParams, side: LowFrontSide): number {
  const { label, wallThickness } = params;
  const edges = label.edges ?? 'back';
  const hosts = (side === 'front' && edges !== 'front') || (side === 'back' && edges !== 'back');
  if (!label.enabled || !hosts) return 0;
  return wallThickness + (label.inset ?? 0) + label.depth + TAB_CLEARANCE_MM;
}

/** The low front the generator cuts, or null for a bin with four full walls. */
export function resolveLowFront(params: BinParams): LowFrontPlan | null {
  const { lowFront } = params;
  if (!lowFront || shapeBlocker(params) !== null) return null;
  const range = lowFrontHeightRange(params);
  if (!range) return null;

  const { innerW, innerD } = cutoutInterior(params);
  const alongX = lowFront.side === 'front' || lowFront.side === 'back';
  const spanMm = (alongX ? innerD : innerW) + 2 * params.wallThickness;
  const widthMm = outerWidthMm(params, lowFront.side);

  const heightMm = Math.min(range.max, Math.max(range.min, lowFront.heightMm));
  const sillZ = resolveBinFloorMm(params) + heightMm;
  const wallTopZ = binDimensions(params).wallHeight + collarHeightMm(params);
  const rimZ = wallTopZ + (params.base.stackingLip ? GRIDFINITY_SPEC.LIP_HEIGHT : 0);

  const backKeep = Math.max(
    Math.min(BACK_KEEP_MM, spanMm * 0.25),
    Math.min(farTabReachMm(params, lowFront.side), spanMm * 0.5)
  );
  const ledgeMm = Math.min(
    Math.max(Math.min(LEDGE_MM, spanMm * 0.2), params.wallThickness + LEDGE_PAST_WALL_MM),
    spanMm - backKeep
  );
  const runMm = spanMm - ledgeMm - backKeep;
  const stepRise = Math.min(STEP_RISE_MM, (rimZ - sillZ) * 0.3);
  const stepZ = sillZ + stepRise;
  const wantedLean = 1 / Math.tan((lowFront.angleDeg * Math.PI) / 180);
  // Thick walls in a shallow bin leave less room than the step asks for.
  const stepLean = Math.min(STEP_LEAN, wantedLean, (runMm * 0.5) / stepRise);
  const slopeLean = Math.min(wantedLean, (runMm - stepRise * stepLean) / (rimZ - stepZ));

  return {
    side: lowFront.side,
    sillZ,
    wallTopZ,
    rimZ,
    heightMm,
    angleDeg: (Math.atan2(1, slopeLean) * 180) / Math.PI,
    steepened: slopeLean < wantedLean - 1e-6,
    ledgeMm,
    stepLean,
    stepZ,
    slopeLean,
    spanMm,
    widthMm,
  };
}

/**
 * Corners of the opening: the back of the ledge, the knee where the step meets
 * the slope, and the slope's end at the rim. `growMm` moves the whole profile
 * into the wall by that distance, square to each face.
 */
export function lowFrontCorners(
  plan: LowFrontPlan,
  growMm = 0
): { readonly ledge: LowFrontPoint; readonly knee: LowFrontPoint; readonly rim: LowFrontPoint } {
  const { ledgeMm, stepLean, slopeLean, stepZ, sillZ, rimZ } = plan;
  const kneeD = ledgeMm + (stepZ - sillZ) * stepLean;
  const stepAt = (z: number): number =>
    ledgeMm + growMm * Math.hypot(1, stepLean) + (z - sillZ) * stepLean;
  const slopeAt = (z: number): number =>
    kneeD + growMm * Math.hypot(1, slopeLean) + (z - stepZ) * slopeLean;
  const turn = slopeLean - stepLean;
  const kneeZ =
    turn > 1e-6
      ? stepZ - (growMm * (Math.hypot(1, slopeLean) - Math.hypot(1, stepLean))) / turn
      : stepZ;
  const ledgeZ = sillZ - growMm;
  return {
    ledge: [stepAt(ledgeZ), ledgeZ],
    knee: [slopeAt(kneeZ), kneeZ],
    rim: [slopeAt(rimZ), rimZ],
  };
}

/** How far the opening reaches inward from the low outer face at height `z`. */
export function lowFrontReachMm(plan: LowFrontPlan, z: number): number {
  if (z <= plan.sillZ) return 0;
  const { ledge, knee } = lowFrontCorners(plan);
  return z < plan.stepZ
    ? ledge[0] + (z - plan.sillZ) * plan.stepLean
    : knee[0] + (z - plan.stepZ) * plan.slopeLean;
}

/** Height of what is left at the depth `d` in from the low outer face. */
export function lowFrontTopZ(plan: LowFrontPlan, d: number): number {
  const { ledge, knee } = lowFrontCorners(plan);
  if (d <= ledge[0]) return plan.sillZ;
  return Math.min(
    plan.rimZ,
    d < knee[0]
      ? plan.sillZ + (d - ledge[0]) / plan.stepLean
      : plan.stepZ + (d - knee[0]) / plan.slopeLean
  );
}

/** Where a label tab may hang, from the cavity's centre: every wall there keeps its full height. */
export interface LabelTabRoom {
  readonly minX: number;
  readonly maxX: number;
  readonly minY: number;
  readonly maxY: number;
}

export function lowFrontTabRoom(params: BinParams): LabelTabRoom | null {
  const plan = resolveLowFront(params);
  if (!plan) return null;
  const nearest = plan.spanMm / 2 - lowFrontReachMm(plan, plan.wallTopZ) - TAB_CLEARANCE_MM;
  return {
    minX: plan.side === 'left' ? -nearest : -Infinity,
    maxX: plan.side === 'right' ? nearest : Infinity,
    minY: plan.side === 'front' ? -nearest : -Infinity,
    maxY: plan.side === 'back' ? nearest : Infinity,
  };
}

/**
 * The box around what the opening takes from the wall on `side`, or null for
 * the wall opposite, which keeps its full height. `u` runs along +X on the
 * front and back walls and along +Y on the others, from the cavity's centre.
 */
export function lowFrontWallBox(
  plan: LowFrontPlan,
  side: LowFrontSide
): { readonly minU: number; readonly maxU: number; readonly minZ: number } | null {
  if (side === plan.side) {
    return { minU: -plan.widthMm / 2, maxU: plan.widthMm / 2, minZ: plan.sillZ };
  }
  const alongX = (s: LowFrontSide): boolean => s === 'front' || s === 'back';
  if (alongX(side) === alongX(plan.side)) return null;
  const reach = lowFrontCorners(plan).rim[0];
  const half = plan.spanMm / 2;
  const fromLowEnd = plan.side === 'front' || plan.side === 'left';
  return fromLowEnd
    ? { minU: -half, maxU: reach - half, minZ: plan.sillZ }
    : { minU: half - reach, maxU: half, minZ: plan.sillZ };
}

function migrateLabel(raw: unknown): LowFrontLabelConfig | undefined {
  if (typeof raw !== 'object' || raw === null) return undefined;
  const { plates, text } = raw as Record<string, unknown>;
  const known = LOW_FRONT_LABEL_PLATES.find((p) => p === plates);
  if (!known) return undefined;
  return typeof text === 'string'
    ? { plates: known, text: text.replace(/\s+/gu, ' ').slice(0, TEXT_MAX_LENGTH) }
    : { plates: known };
}

/** A stored low front as the generator reads it, or undefined so a damaged one leaves no key. */
export function migrateLowFront(raw: unknown): LowFrontConfig | undefined {
  if (typeof raw !== 'object' || raw === null) return undefined;
  const { side, heightMm, angleDeg, label: rawLabel } = raw as Record<string, unknown>;
  const known = LOW_FRONT_SIDES.find((s) => s === side);
  if (!known) return undefined;
  if (typeof heightMm !== 'number' || !Number.isFinite(heightMm)) return undefined;
  if (typeof angleDeg !== 'number' || !Number.isFinite(angleDeg)) return undefined;
  const label = migrateLabel(rawLabel);
  return {
    side: known,
    heightMm: Math.min(LOW_FRONT_MAX_HEIGHT_MM, Math.max(LOW_FRONT_MIN_HEIGHT_MM, heightMm)),
    angleDeg: Math.min(LOW_FRONT_MAX_ANGLE_DEG, Math.max(LOW_FRONT_MIN_ANGLE_DEG, angleDeg)),
    ...(label ? { label } : {}),
  };
}
