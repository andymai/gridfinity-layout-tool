import { baseWallHeight, GRIDFINITY_SPEC } from '@/shared/printSettings/gridfinityGeometry';
import {
  isHingeLid,
  isSocketlessBase,
  LID_FIT_CLEARANCE,
  LID_MAGNET_POST_FLOOR,
  LID_MAGNET_SEAT_GAP,
  lidAnchorZ,
  lidRetentionInterfaceZ,
  MAX_PLATE_THICKNESS_MM,
  resolveLidCavityExtraMm,
  resolveLidHinge,
  retentionBossRadius,
  retentionMagnetInset,
} from '@/shared/types/bin';
import type { BinParams } from '@/shared/types/bin';
import { collarHeightMm } from './binDimensions';
import { isPartialMask } from './cellMask';
import type { LidCompatibilityIssue } from './lidCompatibility';
import { resolveLowFront } from './lowFrontPlan';
import { resolveSlant } from './slantPlan';

function holdsWithMagnets({ lid }: BinParams): boolean {
  if (!isHingeLid(lid)) return lid.attachment === 'magnetic';
  return resolveLidHinge(lid).catchMode === 'magnets' && !lid.stackableTop;
}

export function lidRimBlocker(params: BinParams): LidCompatibilityIssue | null {
  if (resolveSlant(params)) return { id: 'slanted', severity: 'blocker' };
  if (resolveLowFront(params)) return { id: 'lowFront', severity: 'blocker' };
  if (params.wallThickness > MAX_PLATE_THICKNESS_MM) {
    return { id: 'thickWalls', severity: 'blocker' };
  }
  return null;
}

function padTopAboveWallTopMm(params: BinParams): number {
  const { heightUnitMm } = params;
  const cavityExtraMm = resolveLidCavityExtraMm(params);
  return (
    GRIDFINITY_SPEC.LIP_HEIGHT -
    lidAnchorZ(heightUnitMm, LID_FIT_CLEARANCE, cavityExtraMm) +
    lidRetentionInterfaceZ(heightUnitMm, cavityExtraMm, params.lid.retentionMagnet.depth) -
    LID_MAGNET_SEAT_GAP
  );
}

function magnetPocketRoomMm(params: BinParams, interiorHeight: number): number {
  const wallTopAboveFloor =
    interiorHeight + collarHeightMm(params) - GRIDFINITY_SPEC.LIP_SMALL_TAPER;
  return padTopAboveWallTopMm(params) + wallTopAboveFloor - LID_MAGNET_POST_FLOOR;
}

export function lidMagnetIssue(
  params: BinParams,
  interiorHeight: number
): LidCompatibilityIssue | null {
  const { diameter, clearance, depth } = params.lid.retentionMagnet;
  const minHalfMm = retentionMagnetInset(diameter, clearance) + retentionBossRadius(diameter);
  const gridUnitMmY = params.gridUnitMmY ?? params.gridUnitMm;
  if (
    (params.width * params.gridUnitMm) / 2 < minHalfMm ||
    (params.depth * gridUnitMmY) / 2 < minHalfMm
  ) {
    return { id: 'magnetBinTooSmall', severity: 'blocker' };
  }
  if (isSocketlessBase(params.base.style) && params.base.tile !== true) {
    return depth > magnetPocketRoomMm(params, interiorHeight) + 1e-6
      ? { id: 'magnetTooDeepForBin', severity: 'blocker' }
      : null;
  }
  if (depth >= interiorHeight) return { id: 'magnetTooDeepForBin', severity: 'blocker' };
  return interiorHeight - depth < LID_MAGNET_POST_FLOOR
    ? { id: 'magnetTooDeepForBin', severity: 'warning' }
    : null;
}

/**
 * How far the tops of the lid magnet pads are below the wall top, 0 without pads.
 * The worker builds them at `binFaceZ` of `retentionSeatPlanes`: keep the two equal.
 *
 * For a hinged lid, it reads the settings and not `planHingeLid`, which imports
 * the fill height through the label plans.
 */
export function lidMagnetPadDropMm(params: BinParams): number {
  const { base, lid } = params;
  if (!lid.enabled || !base.stackingLip || base.tile === true) return 0;
  if (!holdsWithMagnets(params) || isPartialMask(params.cellMask)) return 0;
  if (lidRimBlocker(params) !== null) return 0;
  const wallHeight = baseWallHeight(base, params.height * params.heightUnitMm);
  if (lidMagnetIssue(params, wallHeight)?.severity === 'blocker') return 0;
  return Math.max(0, -padTopAboveWallTopMm(params) - collarHeightMm(params));
}
