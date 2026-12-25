/** The retention magnets of a lid-compatible base: where they stand and what they add. */

import type { BinParams } from '@/features/bin-designer/types';
import { resolveTrayBottomConfig } from '@/features/bin-designer/types/base';
import {
  LID_CORNER_RADIUS,
  LID_FIT_CLEARANCE,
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
  const { diameter, clearance, edgeMagnets } = tray.retentionMagnet;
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
    retentionMagnetInset(diameter, clearance),
    edgeMagnets,
    radius,
    hasOverhang(overhang) ? overhangExpansion(overhang) : null
  );
  return { sites, radius };
}

/** The part of a disc (mm²) between its centre and `x` and `y`, negative past the centre. */
function quarterDisc(radius: number, x: number, y: number): number {
  const side = Math.sign(x) * Math.sign(y);
  const [a, b] = [Math.min(Math.abs(x), radius), Math.min(Math.abs(y), radius)];
  if (Math.hypot(a, b) <= radius) return side * a * b;
  const under = (to: number): number =>
    to * Math.sqrt(radius ** 2 - to ** 2) + radius ** 2 * Math.asin(to / radius);
  return (side * (under(a) + under(b) - (Math.PI / 2) * radius ** 2)) / 2;
}

/** How far a magnet's share reaches from its centre, to the wall and away from it. */
interface Reach {
  readonly wall: number;
  readonly inner: number;
}

const discWithin = (radius: number, x: Reach, y: Reach): number =>
  quarterDisc(radius, x.wall, y.wall) +
  quarterDisc(radius, x.wall, y.inner) +
  quarterDisc(radius, x.inner, y.wall) +
  quarterDisc(radius, x.inner, y.inner);

/**
 * The magnet bosses of a lid-compatible base (mm³), less their pockets and what
 * the skirt or the floor already fills. With the floor at the bed, a corner boss
 * fills its corner up to the walls.
 *
 * Bosses on opposite walls of a small tray meet. They mirror each other, so each
 * one counts up to the line halfway between them.
 */
export function trayMagnetVolume(params: BinParams, overhang: ResolvedOverhang): number {
  const { sites, radius } = trayMagnets(params, overhang);
  if (sites.length === 0) return 0;
  const tray = resolveTrayBottomConfig(params.base.trayBottom, params.lid.retentionMagnet);
  const { cavityExtraMm, bossFaceZ } = trayJoint(tray, params.heightUnitMm);
  const wallBottomZ = lidWallBottomZ(params.heightUnitMm, LID_FIT_CLEARANCE, cavityExtraMm);
  const nesting = tray.floorAtBed === true;
  const top = nesting ? -LID_TOP_THICKNESS_BASE : 0;
  const height = top - bossFaceZ - (nesting ? resolveBinFloorMm(params) : 0);
  const walled = top - wallBottomZ;
  const { diameter, depth } = tray.retentionMagnet;
  const { addW, addD, offsetX, offsetY } = overhangExpansion(overhang);
  const cavityW = params.width * params.gridUnitMm + addW - 2 * LID_CORNER_RADIUS;
  const cavityD =
    params.depth * (params.gridUnitMmY ?? params.gridUnitMm) + addD - 2 * LID_CORNER_RADIUS;

  const whole: Reach = { wall: radius, inner: radius };
  const beside = (fromCenter: number, cavity: number): Reach => ({
    wall: cavity / 2 - Math.abs(fromCenter),
    inner: Math.min(Math.abs(fromCenter), radius),
  });
  return sites.reduce((sum, { x, y, anchor }) => {
    const acrossX = anchor === 'y' ? whole : beside(x - offsetX, cavityW);
    const acrossY = anchor === 'x' ? whole : beside(y - offsetY, cavityD);
    const openX = { ...acrossX, wall: radius };
    const openY = { ...acrossY, wall: radius };
    const pocket = discWithin(diameter / 2, openX, openY) * depth;
    const inside = discWithin(radius, acrossX, acrossY);
    if (!nesting) {
      return sum + discWithin(radius, openX, openY) * (height - walled) + inside * walled - pocket;
    }
    const filled =
      anchor === 'corner'
        ? (acrossX.wall + acrossX.inner) * (acrossY.wall + acrossY.inner) -
          acrossX.inner * acrossY.inner +
          quarterDisc(radius, acrossX.inner, acrossY.inner)
        : inside;
    return sum + (params.base.solid ? 0 : filled * height) - pocket;
  }, 0);
}
