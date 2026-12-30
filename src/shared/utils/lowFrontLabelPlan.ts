/**
 * The label plates that stand in the low wall of a low front. They use the
 * joint of the wall label slots, and drop in from the top of that wall.
 */

import {
  effectiveLabelSocketClearance,
  isLabelPlateIconId,
  labelPlateWidthInU,
  labelPlateWidthMm,
} from '@/shared/constants/labelPlates';
import type { LabelPlateIconId } from '@/shared/constants/labelPlates';
import { compartmentExtents } from '@/shared/types/bin';
import type { BinParams, LowFrontSide } from '@/shared/types/bin';
import { dividedInterior } from '@/shared/utils/compartmentCavities';
import {
  lowFrontLabelMinHeightMm,
  lowFrontLabelMisfit,
  resolveLowFront,
  widePlateWidthMm,
} from '@/shared/utils/lowFrontPlan';
import type { LowFrontPlan } from '@/shared/utils/lowFrontPlan';
import { resolveOverhang } from '@/shared/utils/overhang';
import { isLiteFloorOpen, resolveBinFloorMm } from '@/shared/utils/slotMath';
import { labelSlotJoint, wallLabelSlotCellOffsets } from '@/shared/utils/wallLabelSlotPlan';
import type { WallLabelSlotPlan } from '@/shared/utils/wallLabelSlotPlan';

/** A gap under the block smaller than this only catches parts, so the block fills it. */
const MIN_GAP_UNDER_BLOCK_MM = 6;
/** Rounding must not choose between two compartments beside one divider. */
const SAME_DISTANCE_MM = 1e-6;
/** How far a block that stands on the floor goes into it. */
const FLOOR_WELD_MM = 0.2;

export type LowFrontLabelProblem = 'tooShort' | 'taper' | 'tooNarrow';

export interface LowFrontLabelPlate {
  /** Along the low wall from the cavity's centre, on the bin's own axis. */
  readonly offset: number;
  readonly widthU: number;
  readonly text: string;
  readonly icon?: LabelPlateIconId;
  /** Compartment whose caption it shows, or null for a plate with its own text. */
  readonly compartmentId: number | null;
}

/** Material behind the low wall, across the whole bin, that gives the slots their back. */
export interface LowFrontLabelBlock {
  readonly depthMm: number;
  readonly topZ: number;
  /** Underside at the block's inner face, and at the wall. They differ when it slopes. */
  readonly innerZ: number;
  readonly wallZ: number;
}

export interface LowFrontLabelPlan {
  readonly plates: readonly LowFrontLabelPlate[];
  /** Null when no plate stands in the front. */
  readonly joint: WallLabelSlotPlan | null;
  /** Null when the wall is thick enough to hold the slots by itself. */
  readonly block: LowFrontLabelBlock | null;
  readonly problem: LowFrontLabelProblem | null;
}

const NO_LABEL: LowFrontLabelPlan = { plates: [], joint: null, block: null, problem: null };

const oneLine = (text: string): string => text.replace(/\s+/gu, ' ').trim();

const runsAlongX = (side: LowFrontSide): boolean => side === 'front' || side === 'back';

/** Compartments that open to the low front, from one end of it to the other. */
function frontCompartments({ compartments }: BinParams, side: LowFrontSide): number[] {
  const { cols, rows, cells } = compartments;
  if (runsAlongX(side)) {
    const row = side === 'front' ? 0 : rows - 1;
    return cells.slice(row * cols, (row + 1) * cols);
  }
  const col = side === 'left' ? 0 : cols - 1;
  return Array.from({ length: rows }, (_, row) => cells[row * cols + col]);
}

/** The compartment nearest to a point on the low wall. The first of two at the same distance. */
function compartmentBehind(params: BinParams, side: LowFrontSide, offset: number): number {
  const ids = [...new Set(frontCompartments(params, side))];
  const interior = dividedInterior(params);
  let nearest = { id: ids[0], gap: Infinity };
  for (const id of ids) {
    const extents = compartmentExtents(params.compartments, id, interior);
    if (!extents) continue;
    const [from, to] = runsAlongX(side)
      ? [extents.xMin, extents.xMax]
      : [extents.yMin, extents.yMax];
    const gap = Math.max(from - offset, offset - to, 0);
    if (gap < nearest.gap - SAME_DISTANCE_MM) nearest = { id, gap };
  }
  return nearest.id;
}

/** What the wide plate shows until a person types its text: the first caption along the front. */
function firstCaption(
  params: BinParams,
  side: LowFrontSide
): Pick<LowFrontLabelPlate, 'text' | 'compartmentId'> {
  const texts = params.compartments.compartmentTexts ?? [];
  const compartmentId =
    frontCompartments(params, side).find((id) => (texts[id] ?? '').trim() !== '') ?? null;
  return { compartmentId, text: compartmentId === null ? '' : texts[compartmentId] };
}

export const lowFrontLabelFallback = (params: BinParams): string =>
  params.lowFront ? oneLine(firstCaption(params, params.lowFront.side).text) : '';

function widePlate(params: BinParams, front: LowFrontPlan): LowFrontLabelPlate[] {
  const widthU = labelPlateWidthInU(widePlateWidthMm(front.widthMm));
  const own = params.lowFront?.label?.text;
  const { text, compartmentId } =
    own === undefined ? firstCaption(params, front.side) : { text: own, compartmentId: null };
  return [{ offset: 0, widthU, text: oneLine(text), compartmentId }];
}

function cellPlates(params: BinParams, front: LowFrontPlan): LowFrontLabelPlate[] {
  const alongX = runsAlongX(front.side);
  const pitch = alongX ? params.gridUnitMm : (params.gridUnitMmY ?? params.gridUnitMm);
  const overhang = resolveOverhang(params.overhang);
  const shift = alongX
    ? (overhang.right - overhang.left) / 2
    : (overhang.back - overhang.front) / 2;
  const { compartmentTexts, labelIcons } = params.compartments;
  return wallLabelSlotCellOffsets(
    alongX ? params.width : params.depth,
    pitch,
    alongX ? params.fractionalEdgeX : params.fractionalEdgeY
  ).map((cell) => {
    const offset = cell - shift;
    const id = compartmentBehind(params, front.side, offset);
    const icon = labelIcons?.[id];
    return {
      offset,
      widthU: 1,
      compartmentId: id,
      text: (compartmentTexts?.[id] ?? '').trim(),
      ...(isLabelPlateIconId(icon) ? { icon } : {}),
    };
  });
}

function blockBehind(
  params: BinParams,
  {
    bossDepthMm,
    bossBottomZ,
    wallTopZ,
  }: Pick<WallLabelSlotPlan, 'bossDepthMm' | 'bossBottomZ' | 'wallTopZ'>
): LowFrontLabelBlock | null {
  if (bossDepthMm <= 0) return null;
  const openFloor = isLiteFloorOpen(params);
  const floorZ = resolveBinFloorMm(params);
  const wallZ = bossBottomZ - bossDepthMm;
  const base = { depthMm: bossDepthMm, topZ: wallTopZ };
  return openFloor || wallZ - floorZ >= MIN_GAP_UNDER_BLOCK_MM
    ? { ...base, innerZ: bossBottomZ, wallZ: Math.max(0, wallZ) }
    : { ...base, innerZ: floorZ - FLOOR_WELD_MM, wallZ: floorZ - FLOOR_WELD_MM };
}

export function planLowFrontLabel(
  params: BinParams,
  clearanceMm = effectiveLabelSocketClearance(params.nozzleSizeMm, params.label.plateFitOffset)
): LowFrontLabelPlan {
  const label = params.lowFront?.label;
  const front = label ? resolveLowFront(params) : null;
  if (!label || !front) return NO_LABEL;
  const misfit = lowFrontLabelMisfit(params, clearanceMm);
  if (misfit) return { ...NO_LABEL, problem: misfit };
  if (front.heightMm < lowFrontLabelMinHeightMm(params))
    return { ...NO_LABEL, problem: 'tooShort' };

  const plates = label.plates === 'wide' ? widePlate(params, front) : cellPlates(params, front);
  const joint = labelSlotJoint(
    labelPlateWidthMm(plates[0].widthU),
    front.sillZ,
    params.wallThickness,
    clearanceMm
  );
  return {
    plates,
    block: blockBehind(params, joint),
    joint: {
      ...joint,
      slots: plates.map(({ offset }) => ({ side: front.side, offset })),
      refusal: null,
    },
    problem: null,
  };
}

/** True when a caption typed for this compartment lands on a plate of the low front. */
export function frontPlateTakesCaption(params: BinParams, compartmentId: number): boolean {
  const texts = params.compartments.compartmentTexts ?? [];
  const compartmentTexts = Array.from(
    { length: Math.max(texts.length, compartmentId + 1) },
    (_, id) => (id === compartmentId ? 'x' : (texts[id] ?? ''))
  );
  const compartments = { ...params.compartments, compartmentTexts };
  return planLowFrontLabel({ ...params, compartments }).plates.some(
    (plate) => plate.compartmentId === compartmentId
  );
}
