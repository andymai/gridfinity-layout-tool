import type { MagnetAnchor } from '@/core/types';
import { forEachCell } from '@/shared/generation/cellDecomposition';
import { outerCornerHoleFilter } from '@/shared/generation/cornerHoles';
import { resolvePitch, type GridUnitInput } from '@/shared/generation/gridPitch';
import type { MagnetHoleStyle } from '@/shared/generation/magnetHoleStyle';
import {
  cellHostsAttachmentHoles,
  socketFootHoles,
  type SocketFootHoleSpec,
} from '@/shared/generation/magnetPositions';
import type { FractionalEdge } from '@/shared/generation/socketCellPlan';
import { isPartialMask, isRegionFilled, type CellMask } from '@/shared/utils/cellMask';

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
