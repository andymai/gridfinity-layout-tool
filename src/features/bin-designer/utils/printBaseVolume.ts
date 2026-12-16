import type { BinParams } from '@/features/bin-designer/types';
import {
  UNDERSIDE_RELIEF_BORDER_MM,
  UNDERSIDE_SUPPORT_RIB_MM,
  isUndersideRelief,
} from '@/features/bin-designer/types/base';
import { GRIDFINITY } from '@/features/bin-designer/constants/gridfinity';
import type { CellInfo } from '@/shared/generation/cellDecomposition';
import { footCornerRadius, footProfileFor } from '@/shared/generation/generatorConstants';
import {
  filledSocketCells,
  overhangFootCells,
  resolveSocketCellPlan,
} from '@/shared/generation/socketCellPlan';
import { socketHeightMm } from '@/shared/printSettings/gridfinityGeometry';
import type { ResolvedOverhang } from '@/shared/utils/overhang';
import { isLiteFloorOpen } from '@/shared/utils/slotMath';
import { roundedRectArea, sweptVolume } from './printFootprint';

/** Thinnest foot the cup builder still hollows, across its inner size (mm). */
const MIN_CUP_MM = 0.2;

function footVolume(w: number, d: number, socketHeight: number, to?: number): number {
  const radius = footCornerRadius(w, d);
  const section = (inset: number): number =>
    Math.max(0, roundedRectArea(w - 2 * inset, d - 2 * inset, Math.max(0, radius - inset)));
  return sweptVolume(section, footProfileFor(socketHeight), to);
}

/** Feet of one size, so a large bin prices each size once. */
export interface FootGroup {
  readonly widthUnits: number;
  readonly depthUnits: number;
  readonly count: number;
}

interface SocketFeet {
  /** The feet on the bin's own grid. */
  readonly own: readonly FootGroup[];
  /** The feet under the part of the body that overhangs it. */
  readonly overhanging: readonly FootGroup[];
}

function grouped(cells: readonly CellInfo[]): FootGroup[] {
  const groups = new Map<string, FootGroup>();
  for (const { widthUnits, depthUnits } of cells) {
    const key = `${widthUnits.toFixed(4)}x${depthUnits.toFixed(4)}`;
    const count = (groups.get(key)?.count ?? 0) + 1;
    groups.set(key, { widthUnits, depthUnits, count });
  }
  return [...groups.values()];
}

/** The feet that the worker's socket walk grows under this bin. */
export function socketFeet(params: BinParams, overhang: ResolvedOverhang): SocketFeet {
  const { base, width, depth, cellMask, gridUnitMm, gridUnitMmY = gridUnitMm } = params;
  const pitch = { x: gridUnitMm, y: gridUnitMmY };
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
    own: grouped(filledSocketCells(width, depth, cellMask, pitch, plan, edge)),
    overhanging: overhang.feet
      ? grouped(overhangFootCells(width, depth, overhang, pitch, plan, edge))
      : [],
  };
}

type Cup = (w: number, d: number) => number;

/**
 * What one cup of a lightweight base takes out of its foot and the floor over
 * it (mm³), by the direction `buildLightweightBase` opens it in.
 */
function cupFor(params: BinParams, socketHeight: number, floorThickness: number): Cup {
  const { base, wallThickness: wall } = params;
  const inner = (border: number, cut: Cup): Cup => {
    return (w, d) => {
      const innerW = w - 2 * border;
      const innerD = d - 2 * border;
      return innerW <= MIN_CUP_MM || innerD <= MIN_CUP_MM ? 0 : cut(innerW, innerD);
    };
  };
  if (isUndersideRelief(base)) {
    return inner(UNDERSIDE_RELIEF_BORDER_MM, (w, d) => {
      const ribs = UNDERSIDE_SUPPORT_RIB_MM * (w + d - UNDERSIDE_SUPPORT_RIB_MM) * socketHeight;
      return footVolume(w, d, socketHeight) - ribs;
    });
  }
  if (!isLiteFloorOpen(params)) {
    return inner(wall, (w, d) => footVolume(w, d, socketHeight, socketHeight - wall));
  }
  const raised = base.spacer ? 0 : wall;
  return inner(wall, (w, d) => {
    const mouth = roundedRectArea(w, d, footCornerRadius(w, d));
    return footVolume(w, d, socketHeight) + mouth * Math.max(0, floorThickness - raised);
  });
}

/** The feet under a body with a socket (mm³), less what a lightweight base opens in its floor. */
export function socketBaseVolume(
  params: BinParams,
  feet: SocketFeet,
  floorThickness: number
): number {
  const { base, gridUnitMm, gridUnitMmY = gridUnitMm } = params;
  const socketHeight = socketHeightMm(base.lowProfile);
  const cup = base.lightweight || base.spacer ? cupFor(params, socketHeight, floorThickness) : null;
  const sum = (groups: readonly FootGroup[], cut: Cup | null): number =>
    groups.reduce((total, { widthUnits, depthUnits, count }) => {
      const w = widthUnits * gridUnitMm - GRIDFINITY.TOLERANCE;
      const d = depthUnits * gridUnitMmY - GRIDFINITY.TOLERANCE;
      return total + count * (footVolume(w, d, socketHeight) - (cut?.(w, d) ?? 0));
    }, 0);
  return sum(feet.own, cup) + sum(feet.overhanging, null);
}
