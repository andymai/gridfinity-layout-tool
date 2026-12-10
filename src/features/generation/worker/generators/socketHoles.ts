/**
 * Magnet/screw holes of the bin base socket: where they go, and the tool that
 * cuts one. Shared by the fused socket (`buildBaseSocket`) and the preview mesh
 * that copies one foot of each kind (`socketPreviewMesh`).
 */

import { cylinder, fuse, unwrap } from 'brepjs';
import type { DisposalScope, Shape3D } from 'brepjs';
import { forEachCell } from './generatorTypes';
import { resolvePitch, type GridUnitInput } from './gridPitch';
import { cellHostsAttachmentHoles } from './baseplateMagnets';
import { buildMagnetHoleCutter } from './magnetHoleCutter';
import type { FractionalEdge } from './socketBuilder';
import { outerCornerHoleFilter } from '@/shared/generation/cornerHoles';
import { socketFootHoles, type SocketFootHoleSpec } from '@/shared/generation/magnetPositions';
import type { MagnetHoleStyle } from '@/shared/generation/magnetHoleStyle';
import type { MagnetAnchor } from '@/core/types';
import { isPartialMask, isRegionFilled, type CellMask } from '@/shared/utils/cellMask';

export interface SocketHoleCutterSpec {
  readonly withMagnet: boolean;
  readonly withScrew: boolean;
  readonly magnetRadius: number;
  readonly magnetDepth: number;
  readonly screwRadius: number;
  readonly holeStyle: MagnetHoleStyle;
  readonly socketHeight: number;
}

/**
 * The hole tool for one mouth, its base at z=0, built once per mouth and owned
 * by `scope`. A cell too small to open the chamfer keeps the plain mouth on the
 * same bore, so the magnet still seats where it should.
 */
export function socketHoleCutters(
  scope: DisposalScope,
  spec: SocketHoleCutterSpec
): (chamfer: boolean) => Shape3D {
  const templates = new Map<boolean, Shape3D>();
  return (chamfer: boolean): Shape3D => {
    const cached = templates.get(chamfer);
    if (cached) return cached;
    const magnetCutout = spec.withMagnet
      ? scope.register(
          buildMagnetHoleCutter({
            radius: spec.magnetRadius,
            height: spec.magnetDepth,
            style: { crushRibs: spec.holeStyle.crushRibs, chamfer },
          })
        )
      : null;
    const screwCutout = spec.withScrew
      ? scope.register(cylinder(spec.screwRadius, spec.socketHeight))
      : null;
    // Each single cutout is already registered; only a fused pair is new.
    const cutout: Shape3D =
      magnetCutout && screwCutout
        ? scope.register(unwrap(fuse(magnetCutout, screwCutout)))
        : ((magnetCutout || screwCutout) as Shape3D);
    templates.set(chamfer, cutout);
    return cutout;
  };
}

export interface SocketHoleSite {
  readonly x: number;
  readonly y: number;
  readonly chamfer: boolean;
}

/**
 * Where the base socket's magnet/screw holes go, in bin-centered mm.
 *
 * Placed on the plate's cell decomposition, NOT the socket's sub-cells, so the
 * magnets line up with a baseplate whatever the feet are split into.
 */
export function socketHoleSites(
  gridW: number,
  gridD: number,
  withMagnet: boolean,
  withScrew: boolean,
  magnetRadius: number,
  screwRadius: number,
  gridUnitMm: GridUnitInput,
  cellMask: CellMask | undefined,
  fractionalEdge: FractionalEdge,
  anchor: MagnetAnchor,
  holeStyle: MagnetHoleStyle,
  cornersOnly: boolean
): SocketHoleSite[] {
  if (!withMagnet && !withScrew) return [];
  const usingMask = isPartialMask(cellMask);
  const { x: unitX, y: unitY } = resolvePitch(gridUnitMm);
  const totalW_mm = gridW * unitX;
  const totalD_mm = gridD * unitY;
  const holeRadius = Math.max(withMagnet ? magnetRadius : 0, withScrew ? screwRadius : 0);

  const footHoles: SocketFootHoleSpec = {
    magnetRadius: withMagnet ? magnetRadius : 0,
    screwRadius: withScrew ? screwRadius : 0,
    chamfer: holeStyle.chamfer,
    pitchX: unitX,
    pitchY: unitY,
    anchor,
    ...(cornersOnly ? { cornersOf: { width: gridW, depth: gridD } } : {}),
  };
  const holeCells: Array<{ positions: Array<[number, number]>; chamfer: boolean }> = [];
  forEachCell(
    gridW,
    gridD,
    (cell) => {
      if (!cellHostsAttachmentHoles(cell, holeRadius, unitX, unitY)) return;
      if (usingMask) {
        const leftUnit = (cell.centerX + totalW_mm / 2 - (cell.widthUnits * unitX) / 2) / unitX;
        const bottomUnit = (cell.centerY + totalD_mm / 2 - (cell.depthUnits * unitY) / 2) / unitY;
        if (!isRegionFilled(cellMask, leftUnit, bottomUnit, cell.widthUnits, cell.depthUnits)) {
          return;
        }
      }
      holeCells.push(socketFootHoles(cell, footHoles));
    },
    { gridUnitMm, fractionalEdgeX: fractionalEdge.x, fractionalEdgeY: fractionalEdge.y }
  );
  const keep = cornersOnly
    ? outerCornerHoleFilter(holeCells.flatMap((c) => c.positions))
    : () => true;
  const sites: SocketHoleSite[] = [];
  for (const { positions, chamfer } of holeCells) {
    for (const site of positions) {
      if (keep(site)) sites.push({ x: site[0], y: site[1], chamfer });
    }
  }
  return sites;
}
