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

/** The part of a quarter disc (mm²) within `x` and `y` of its centre. */
function quarterDisc(radius: number, x: number, y: number): number {
  const [a, b] = [Math.min(x, radius), Math.min(y, radius)];
  if (Math.hypot(a, b) <= radius) return a * b;
  const under = (side: number): number =>
    side * Math.sqrt(radius ** 2 - side ** 2) + radius ** 2 * Math.asin(side / radius);
  return (under(a) + under(b) - (Math.PI / 2) * radius ** 2) / 2;
}

/** How far something reaches from a magnet's centre: along x and y, to the wall and away from it. */
interface Reach {
  readonly wall: readonly [number, number];
  readonly inner: readonly [number, number];
}

const discWithin = (radius: number, { wall, inner }: Reach): number =>
  [wall[0], inner[0]]
    .flatMap((x) => [wall[1], inner[1]].map((y) => quarterDisc(radius, x, y)))
    .reduce((sum, area) => sum + area, 0);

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
  const toWall = radius + LID_MAGNET_LIP_CLEARANCE - LID_CORNER_RADIUS;
  const { offsetX, offsetY } = overhangExpansion(overhang);

  return sites.reduce((sum, { x, y, anchor }) => {
    const [onX, onY] = [anchor !== 'y', anchor !== 'x'];
    const inner = [
      onX ? Math.min(Math.abs(x - offsetX), radius) : radius,
      onY ? Math.min(Math.abs(y - offsetY), radius) : radius,
    ] as const;
    const whole = [radius, radius] as const;
    const inside = discWithin(radius, {
      wall: [onX ? toWall : radius, onY ? toWall : radius],
      inner,
    });
    const pocket = discWithin(diameter / 2, { wall: whole, inner }) * depth;
    if (!nesting) {
      const boss = discWithin(radius, { wall: whole, inner });
      return sum + boss * (height - walled) + inside * walled - pocket;
    }
    const filled =
      anchor === 'corner'
        ? toWall * (toWall + inner[0] + inner[1]) + quarterDisc(radius, ...inner)
        : inside;
    return sum + (params.base.solid ? 0 : filled * height) - pocket;
  }, 0);
}
