/** The retention magnets of a lid-compatible base: where they stand and what they add. */

import type { BinParams } from '@/features/bin-designer/types';
import { resolveTrayBottomConfig } from '@/features/bin-designer/types/base';
import {
  LID_CORNER_RADIUS,
  LID_FIT_CLEARANCE,
  LID_MAGNET_LIP_CLEARANCE,
  LID_TOP_THICKNESS_BASE,
  lidWallBottomZ,
  retentionBossRadius,
  retentionMagnetInset,
} from '@/features/bin-designer/types/lid';
import { trayJoint } from '@/shared/utils/binDimensions';
import { isPartialMask } from '@/shared/utils/cellMask';
import { hasOverhang, overhangExpansion, type ResolvedOverhang } from '@/shared/utils/overhang';
import {
  retentionMagnetPositions,
  type RetentionMagnetPlacement,
} from '@/shared/utils/retentionMagnetPlacement';
import { resolveBinFloorMm } from '@/shared/utils/slotMath';

/**
 * A lid-compatible base's retention magnets where the generator places them, so
 * an edge-magnet setting that a short wall cannot take adds none here either.
 */
export function trayMagnets(
  params: BinParams,
  overhang: ResolvedOverhang
): { readonly sites: readonly RetentionMagnetPlacement[]; readonly radius: number } {
  const tray = resolveTrayBottomConfig(params.base.trayBottom, params.lid.retentionMagnet);
  const { diameter, edgeMagnets } = tray.retentionMagnet;
  const radius = retentionBossRadius(diameter);
  if (
    params.base.style !== 'lid' ||
    tray.attachment !== 'magnetic' ||
    isPartialMask(params.cellMask)
  ) {
    return { sites: [], radius };
  }
  const sites = retentionMagnetPositions(
    params.width,
    params.depth,
    params.gridUnitMm,
    params.gridUnitMmY ?? params.gridUnitMm,
    retentionMagnetInset(diameter),
    edgeMagnets,
    radius,
    hasOverhang(overhang) ? overhangExpansion(overhang) : null
  );
  return { sites, radius };
}

/** The part of a circle (mm²) that lies past a line, where `depth` is how far it reaches. */
function segmentArea(radius: number, depth: number): number {
  const toLine = radius - depth;
  return radius ** 2 * Math.acos(toLine / radius) - toLine * Math.sqrt(radius ** 2 - toLine ** 2);
}

/**
 * The magnet bosses of a lid-compatible base (mm³), less their pockets and what
 * the skirt or the floor already fills. With the floor at the bed, a corner boss
 * fills its corner up to the walls.
 */
export function trayMagnetVolume(params: BinParams, overhang: ResolvedOverhang): number {
  const { sites, radius } = trayMagnets(params, overhang);
  if (sites.length === 0) return 0;
  const tray = resolveTrayBottomConfig(params.base.trayBottom, params.lid.retentionMagnet);
  const { cavityExtraMm, bossFaceZ } = trayJoint(tray, params.heightUnitMm);
  const wallBottomZ = lidWallBottomZ(params.heightUnitMm, LID_FIT_CLEARANCE, cavityExtraMm);
  const circle = Math.PI * radius ** 2;
  const inWall = segmentArea(radius, LID_CORNER_RADIUS - LID_MAGNET_LIP_CLEARANCE);
  const nesting = tray.floorAtBed === true;
  const top = nesting ? -LID_TOP_THICKNESS_BASE : 0;
  const height = top - bossFaceZ - (nesting ? resolveBinFloorMm(params) : 0);
  const walled = top - Math.max(bossFaceZ, wallBottomZ);
  const pocket = Math.PI * (tray.retentionMagnet.diameter / 2) ** 2 * tray.retentionMagnet.depth;
  return sites.reduce((sum, { anchor }) => {
    const sides = anchor === 'corner' ? 2 : 1;
    if (!nesting) return sum + circle * height - sides * inWall * walled - pocket;
    const reach = 2 * radius + LID_MAGNET_LIP_CLEARANCE - LID_CORNER_RADIUS;
    const area =
      sides === 2 ? reach ** 2 - (1 - Math.PI / 4) * radius ** 2 : circle - sides * inWall;
    return sum + (params.base.solid ? 0 : area * height) - pocket;
  }, 0);
}
