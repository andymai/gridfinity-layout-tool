import { DEFAULT_MAGNET_ANCHOR } from '@/core/types';
import type { BinParams } from '@/features/bin-designer/types';
import {
  HOLE_PAD_MARGIN_MM,
  UNDERSIDE_RELIEF_BORDER_MM,
  UNDERSIDE_SUPPORT_RIB_MM,
  isMagnetStyle,
  isScrewStyle,
  isUndersideRelief,
} from '@/features/bin-designer/types/base';
import { GRIDFINITY } from '@/features/bin-designer/constants/gridfinity';
import type { CellInfo } from '@/shared/generation/cellDecomposition';
import {
  MAGNET_FLOOR,
  footCornerRadius,
  footProfileFor,
} from '@/shared/generation/generatorConstants';
import { magnetHoleStyleFrom } from '@/shared/generation/magnetHoleStyle';
import {
  filledSocketCells,
  overhangFootCells,
  resolveSocketCellPlan,
} from '@/shared/generation/socketCellPlan';
import { socketHoleSites, type SocketHoleSite } from '@/shared/generation/socketHoleSites';
import { socketHeightMm } from '@/shared/printSettings/gridfinityGeometry';
import { cutoutInterior } from '@/shared/utils/binDimensions';
import { isPartialMask } from '@/shared/utils/cellMask';
import {
  cavityCorners,
  compartmentsAreRectangular,
  hasMultipleCompartments,
} from '@/shared/utils/compartmentCavities';
import type { ResolvedOverhang } from '@/shared/utils/overhang';
import { isLiteFloorOpen } from '@/shared/utils/slotMath';
import { buildOverrideLookup } from './compartments';
import { roundedRectArea, sweptVolume } from './printFootprint';

/** Thinnest foot the cup builder still hollows, across its inner size (mm). */
const MIN_CUP_MM = 0.2;

interface SocketFeet {
  /** The feet on the bin's own grid. */
  readonly own: readonly CellInfo[];
  /** The feet under the part of the body that overhangs it. */
  readonly overhanging: readonly CellInfo[];
}

interface Rect {
  readonly x0: number;
  readonly x1: number;
  readonly y0: number;
  readonly y1: number;
}

const EVERYWHERE: Rect = { x0: -Infinity, x1: Infinity, y0: -Infinity, y1: Infinity };

function centredRect(x: number, y: number, w: number, d: number): Rect {
  return { x0: x - w / 2, x1: x + w / 2, y0: y - d / 2, y1: y + d / 2 };
}

function intersection(a: Rect, b: Rect): Rect {
  return {
    x0: Math.max(a.x0, b.x0),
    x1: Math.min(a.x1, b.x1),
    y0: Math.max(a.y0, b.y0),
    y1: Math.min(a.y1, b.y1),
  };
}

function areaWithin(rect: Rect, windows: readonly Rect[]): number {
  return windows.reduce((sum, window) => {
    const { x0, x1, y0, y1 } = intersection(rect, window);
    return sum + Math.max(0, x1 - x0) * Math.max(0, y1 - y0);
  }, 0);
}

function pitchOf(params: BinParams): { x: number; y: number } {
  return { x: params.gridUnitMm, y: params.gridUnitMmY ?? params.gridUnitMm };
}

/** The feet that the worker's socket walk grows under this bin. */
export function socketFeet(params: BinParams, overhang: ResolvedOverhang): SocketFeet {
  const { base, width, depth, cellMask } = params;
  const pitch = pitchOf(params);
  const edge = { x: params.fractionalEdgeX, y: params.fractionalEdgeY };
  const plan = resolveSocketCellPlan(
    base.halfSockets,
    base.footLatticeX,
    base.footLatticeY,
    cellMask,
    width,
    depth
  );
  return {
    own: filledSocketCells(width, depth, cellMask, pitch, plan, edge),
    overhanging: overhang.feet ? overhangFootCells(width, depth, overhang, pitch, plan, edge) : [],
  };
}

function footVolume(w: number, d: number, socketHeight: number): number {
  const radius = footCornerRadius(w, d);
  const section = (inset: number): number =>
    Math.max(0, roundedRectArea(w - 2 * inset, d - 2 * inset, Math.max(0, radius - inset)));
  return sweptVolume(section, footProfileFor(socketHeight));
}

interface FootHoles {
  readonly magnetRadius: number;
  readonly screwRadius: number;
  readonly sites: readonly SocketHoleSite[];
}

function footHoles(params: BinParams): FootHoles | null {
  const { base } = params;
  const withMagnet = isMagnetStyle(base.style) && !base.spacer;
  const withScrew = isScrewStyle(base.style) && !base.spacer;
  if (!withMagnet && !withScrew) return null;
  const magnetRadius = withMagnet ? base.magnetDiameter / 2 : 0;
  const screwRadius = withScrew ? base.screwDiameter / 2 : 0;
  const sites = socketHoleSites(
    params.width,
    params.depth,
    withMagnet,
    withScrew,
    magnetRadius,
    screwRadius,
    pitchOf(params),
    params.cellMask,
    { x: params.fractionalEdgeX, y: params.fractionalEdgeY },
    params.magnetAnchor ?? DEFAULT_MAGNET_ANCHOR,
    magnetHoleStyleFrom(base),
    base.cornerHolesOnly === true
  );
  return { magnetRadius, screwRadius, sites };
}

/** The magnet and screw holes in the feet (mm³), without their ribs and chamfers. */
export function socketHoleVolume(params: BinParams): number {
  const holes = footHoles(params);
  if (!holes) return 0;
  const magnet = Math.PI * holes.magnetRadius ** 2;
  const screw = Math.PI * holes.screwRadius ** 2;
  const socketHeight = socketHeightMm(params.base.lowProfile);
  const magnetDepth = magnet > 0 ? params.base.magnetDepth : 0;
  const perSite =
    Math.max(magnet, screw) * magnetDepth + screw * Math.max(0, socketHeight - magnetDepth);
  return perSite * holes.sites.length;
}

/** The floor of each compartment, which is as far as a cup may open under a divider. */
function compartmentFloors(params: BinParams): readonly Rect[] {
  if (
    !hasMultipleCompartments(params) ||
    !compartmentsAreRectangular(params) ||
    isPartialMask(params.cellMask)
  ) {
    return [EVERYWHERE];
  }
  const { innerW, innerD, offsetX, offsetY } = cutoutInterior(params);
  const overrides = buildOverrideLookup(params.compartments.dividerOverrides);
  const floors: Rect[] = [];
  for (const id of new Set(params.compartments.cells)) {
    const corners = cavityCorners(params, innerW, innerD, id, overrides);
    if (!corners) continue;
    const { bl, br, tr, tl } = corners;
    floors.push({
      x0: offsetX + (bl[0] + tl[0]) / 2,
      x1: offsetX + (br[0] + tr[0]) / 2,
      y0: offsetY + (bl[1] + br[1]) / 2,
      y1: offsetY + (tl[1] + tr[1]) / 2,
    });
  }
  return floors;
}

/** The four openings that the crossed ribs under a relieved foot leave. */
function ribOpenings({ centerX: x, centerY: y }: CellInfo): readonly Rect[] {
  const half = UNDERSIDE_SUPPORT_RIB_MM / 2;
  const left = { x0: -Infinity, x1: x - half };
  const right = { x0: x + half, x1: Infinity };
  const front = { y0: -Infinity, y1: y - half };
  const back = { y0: y + half, y1: Infinity };
  return [
    { ...left, ...front },
    { ...left, ...back },
    { ...right, ...front },
    { ...right, ...back },
  ];
}

/**
 * What the cup in one foot of a lightweight base takes out of the foot and the
 * floor over it (mm³).
 */
type CupVolume = (cell: CellInfo, footW: number, footD: number) => number;

function cupVolume(params: BinParams, socketHeight: number, floorThickness: number): CupVolume {
  const { base, wallThickness } = params;
  const relief = isUndersideRelief(base);
  const floorOpen = isLiteFloorOpen(params);
  const border = relief ? UNDERSIDE_RELIEF_BORDER_MM : wallThickness;
  // As `buildLightweightBase` shifts the cup in its foot: up off a closed
  // bottom, or down under a closed top.
  const rise = relief || base.spacer ? 0 : floorOpen ? wallThickness : -wallThickness;
  const floors = floorOpen ? compartmentFloors(params) : null;
  const profile = footProfileFor(socketHeight);

  const holes = footHoles(params);
  const holeRadius = holes ? Math.max(holes.magnetRadius, holes.screwRadius) : 0;
  // A square of the pad's area, so that its overlap with the cup is exact.
  const padSide = Math.sqrt(Math.PI) * (holeRadius + HOLE_PAD_MARGIN_MM);
  const pads = holes?.sites.map(({ x, y }) => centredRect(x, y, padSide, padSide)) ?? [];
  const padTop =
    floorOpen && isMagnetStyle(base.style) ? base.magnetDepth + MAGNET_FLOOR - socketHeight : 0;

  return (cell, footW, footD) => {
    const w = footW - 2 * border;
    const d = footD - 2 * border;
    if (w <= MIN_CUP_MM || d <= MIN_CUP_MM) return 0;
    const openings = floors ?? (relief ? ribOpenings(cell) : [EVERYWHERE]);
    const radius = footCornerRadius(w, d);
    const sectionAt = (inset: number): Rect =>
      centredRect(
        cell.centerX,
        cell.centerY,
        Math.max(0, w - 2 * inset),
        Math.max(0, d - 2 * inset)
      );
    const open = (inset: number): number => {
      const rounding = (4 - Math.PI) * Math.max(0, radius - inset) ** 2;
      return Math.max(0, areaWithin(sectionAt(inset), openings) - rounding);
    };
    const near = pads.filter((pad) => areaWithin(pad, [sectionAt(0)]) > 0);
    const padded = (inset: number): number =>
      near.reduce((sum, pad) => sum + areaWithin(intersection(pad, sectionAt(inset)), openings), 0);

    const bottom = socketHeight + Math.min(0, rise);
    const throughFloor = floorOpen ? Math.max(0, floorThickness - rise) : 0;
    const cup = sweptVolume(open, profile, bottom) + open(0) * throughFloor;
    const aboveMouth = Math.min(throughFloor, Math.max(0, padTop - rise));
    const belowPads = sweptVolume(padded, profile, Math.max(0, rise - padTop));
    const pad = sweptVolume(padded, profile, bottom) - belowPads + padded(0) * aboveMouth;
    return cup - pad;
  };
}

/** The feet under a body with a socket (mm³), less what a lightweight base opens in its floor. */
export function socketBaseVolume(
  params: BinParams,
  feet: SocketFeet,
  floorThickness: number
): number {
  const { base } = params;
  const pitch = pitchOf(params);
  const socketHeight = socketHeightMm(base.lowProfile);
  const cup =
    base.lightweight || base.spacer ? cupVolume(params, socketHeight, floorThickness) : null;
  const sum = (cells: readonly CellInfo[], cut: CupVolume | null): number =>
    cells.reduce((total, cell) => {
      const w = cell.widthUnits * pitch.x - GRIDFINITY.TOLERANCE;
      const d = cell.depthUnits * pitch.y - GRIDFINITY.TOLERANCE;
      return total + footVolume(w, d, socketHeight) - (cut?.(cell, w, d) ?? 0);
    }, 0);
  return sum(feet.own, cup) + sum(feet.overhanging, null);
}
