/**
 * Mount-down screw hole emitter for the direct baseplate mesh.
 *
 * The BREP cutter in `baseplateScrews` and this emitter describe the same hole
 * from opposite ends: that build puts the plate's top face at Z=0 and grows
 * downward, while this mesh puts the slab bottom at Z=0 and grows up. Both read
 * `screwCutDepths`, which measures every feature DOWN FROM THE TOP FACE, and
 * each converts once, here in {@link addScrewHoleAt} and nowhere else.
 *
 * Pattern (per hole), mirroring `directMeshMagnets`:
 *   - Cancel disc on the entry plane facing -Z, against the surface the screw
 *     enters (top face for a margin site, pocket floor for a floor site). A junction has no face to punch: the
 *     post is a knife edge at the top, so it gets the bore wall instead, drawn
 *     only where the bore passes through the post.
 *   - Head recess band: a truncated cone (countersink) or a plain cylinder plus
 *     a shoulder annulus (counterbore).
 *   - Shaft band down to the underside, since a screw that stops inside the
 *     plate fastens nothing.
 *   - Cancel disc on the slab bottom facing +Z, against the face that covers it.
 */

import type { ScrewHoleParams } from '@/core/types/baseplate';
import {
  resolveScrewHeadDiameter,
  screwCutDepths,
  screwHeadRecessDepth,
} from '@/shared/generation/screwHolePlan';
import type { MeshBuilder } from './directMeshBuilder';
import { CIRCLE_SEGMENTS } from './directMeshBuilder';
import type { Reach, Stretch } from './directMeshHoles';
import { addHoleDisc, addHoleWalls, mergeHoles } from './directMeshHoles';
import { circlePoints } from './directMeshShapes';
import type { MagnetHoleStyle } from '@/shared/generation/magnetHoleStyle';
import {
  MAGNET_CHAMFER_MM,
  PLAIN_MAGNET_HOLE,
  magnetBoreProfile,
  magnetBoreSegments,
} from '@/shared/generation/magnetHoleStyle';
import type { ResolvedScrewHole } from '@/shared/generation/screwHolePlacement';
import { junctionPostDepthMm } from '@/shared/generation/screwJunctionPlan';

type UnitCircle = ReadonlyArray<readonly [number, number]>;

/**
 * A junction screw's bore: open from the top face down through the post, so
 * the plate face and the pocket walls around the crossing must stop at it.
 */
export interface JunctionBore {
  readonly x: number;
  readonly y: number;
  readonly radius: number;
}

/**
 * Radius of the cut that opens at the top face over a junction, matching the
 * BREP template: the head when there is a recess to cut, else the shaft.
 */
export function junctionBoreRadius(params: ScrewHoleParams): number {
  const shaftRadius = params.diameter / 2;
  const headRadius = resolveScrewHeadDiameter(params.headStyle, params.headDiameter) / 2;
  return headRadius > shaftRadius && screwHeadRecessDepth(params) > 0 ? headRadius : shaftRadius;
}

export function junctionBores(
  holes: readonly ResolvedScrewHole[],
  params: ScrewHoleParams | undefined
): JunctionBore[] {
  if (params === undefined) return [];
  const radius = junctionBoreRadius(params);
  return holes.filter((h) => h.site === 'junction').map(({ x, y }) => ({ x, y, radius }));
}

/** Below this a shaft would have no walls. */
const MIN_FEATURE_MM = 1e-6;

/**
 * The head-wide bore above a junction screw's seat. Each ring vertex rises only
 * to the depth where that point of the bore enters the post, so the wall stops
 * where the pocket's air begins: the edge the pocket walls are notched down to
 * (`addPocketWalls`), and the plate face stops at the bore's rim.
 */
function addJunctionBore(
  mb: MeshBuilder,
  cx: number,
  cy: number,
  radius: number,
  zTop: number,
  zSeat: number,
  profileHeightMm: number,
  unit: UnitCircle
): void {
  const seatDepth = zTop - zSeat;
  const top = new Array<number>(unit.length);
  const bot = new Array<number>(unit.length);
  for (let i = 0; i < unit.length; i++) {
    const [ux, uy] = unit[i];
    const entry = junctionPostDepthMm(ux * radius, uy * radius, profileHeightMm);
    const z = zTop - Math.min(entry, seatDepth);
    top[i] = mb.pushVertex(cx + ux * radius, cy + uy * radius, z, 0, 0, 0);
    bot[i] = mb.pushVertex(cx + ux * radius, cy + uy * radius, zSeat, 0, 0, 0);
  }
  for (let i = 0; i < unit.length; i++) {
    const j = (i + 1) % unit.length;
    mb.pushQuad(top[i], top[j], bot[j], bot[i]);
  }
}

/** The pocket of the magnet that a screw goes through. Both have the same center. */
export interface MagnetPocket {
  readonly radius: number;
  readonly depth: number;
  readonly style: MagnetHoleStyle;
}

function pocketStretches(
  { radius, depth, style }: MagnetPocket,
  zEntry: number,
  segments: number
): Stretch[] {
  const bore = magnetBoreProfile(radius, style, segments).map(([x, y]) => Math.hypot(x, y));
  const zFloor = zEntry - depth;
  if (!style.chamfer) return [{ top: bore, zTop: zEntry, bottom: bore, zBottom: zFloor }];
  const mouth = bore.map(() => radius + MAGNET_CHAMFER_MM);
  const zBore = zEntry - MAGNET_CHAMFER_MM;
  return [
    { top: mouth, zTop: zEntry, bottom: bore, zBottom: zBore },
    { top: bore, zTop: zBore, bottom: bore, zBottom: zFloor },
  ];
}

/**
 * Emit a single mount-down screw hole at the hole's absolute position.
 *
 * `totalHeightMm` is the plate's printed height, so the entry plane lands on the
 * top face for a margin site, at the head seat for a junction site and on the
 * pocket floor for a floor site. `magnet` is the pocket around a floor site, if any:
 * the two are one hole.
 */
export function addScrewHoleAt(
  mb: MeshBuilder,
  hole: ResolvedScrewHole,
  params: ScrewHoleParams,
  totalHeightMm: number,
  profileHeightMm: number,
  magnet?: MagnetPocket
): void {
  const { x: sx, y: sy, site } = hole;
  const { entryBelowTop, recessDepth, throughDepth } = screwCutDepths(
    params,
    site,
    profileHeightMm,
    totalHeightMm,
    hole.seatBelowTopMm
  );
  if (throughDepth <= 0) return;

  const zEntry = totalHeightMm - entryBelowTop;
  const zBottom = zEntry - throughDepth;

  const shaftRadius = params.diameter / 2;
  const headRadius = resolveScrewHeadDiameter(params.headStyle, params.headDiameter) / 2;
  // The plate provisions the pad, so the recess normally fits with retaining
  // material to spare. The clamp matters only for a plate handed none: the BREP
  // cut just removes nothing below the underside there, and the draft must not
  // hang a cone under the plate instead.
  const recess = headRadius > shaftRadius ? Math.max(0, Math.min(recessDepth, throughDepth)) : 0;
  const zRecess = zEntry - recess;
  const recessRatio = recessDepth > 0 ? recess / recessDepth : 1;
  const recessBottomRadius =
    params.headStyle === 'counterbore'
      ? headRadius
      : headRadius + (shaftRadius - headRadius) * recessRatio;
  const axis = [sx, sy] as const;
  const unit = circlePoints(
    1,
    magnetBoreSegments(magnet?.style ?? PLAIN_MAGNET_HOLE, CIRCLE_SEGMENTS)
  );
  const round = (radius: number): Reach => unit.map(() => radius);
  const screw: Stretch[] = [];
  if (recess > 0) {
    screw.push({
      top: round(headRadius),
      zTop: zEntry,
      bottom: round(recessBottomRadius),
      zBottom: zRecess,
    });
  }
  if (zRecess - zBottom > MIN_FEATURE_MM) {
    screw.push({
      top: round(shaftRadius),
      zTop: zRecess,
      bottom: round(shaftRadius),
      zBottom,
    });
  }
  if (screw.length === 0) return;
  const stretches = magnet
    ? mergeHoles(screw, pocketStretches(magnet, zEntry, unit.length))
    : screw;

  if (site === 'junction') {
    addJunctionBore(
      mb,
      sx,
      sy,
      junctionBoreRadius(params),
      totalHeightMm,
      zEntry,
      profileHeightMm,
      unit
    );
  } else {
    addHoleDisc(mb, axis, zEntry, stretches[0].top, -1, unit);
  }
  addHoleWalls(mb, axis, stretches, unit);
}
