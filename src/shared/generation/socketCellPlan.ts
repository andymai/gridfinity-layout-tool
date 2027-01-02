import type { BinParams, FootLattice } from '@/shared/types/bin';
import { OVER_TILE_MIN_MARGIN_MM } from '@/core/baseplateDefaults';
import { isFractional } from '@/core/constants';
import {
  forEachCell,
  frameCells,
  type CellInfo,
  type ForEachCellOptions,
} from '@/shared/generation/cellDecomposition';
import { resolvePitch, type GridUnitInput } from '@/shared/generation/gridPitch';
import {
  hasHalfBinDetail,
  isPartialMask,
  isRegionFilled,
  type CellMask,
} from '@/shared/utils/cellMask';
import { hasOverhang, overhangBaseSides, type ResolvedOverhang } from '@/shared/utils/overhang';

/**
 * The foot layout the socket walk builds, resolved from the user's base
 * settings and the bin's mask.
 *
 * A foot has to land inside one pocket — adjacent pockets are separated by a
 * ridge — so which layout seats depends on where the bin sits, PER AXIS. Half-bin
 * mode can place a bin half a unit off-grid on one axis and on-grid on the
 * other, and a layout applied to both axes at once straddles ridges on whichever
 * one it got wrong.
 */
export interface SocketCellPlan {
  /** Uniform 0.5u feet everywhere: seats at either offset, at the most feet. */
  readonly halfSockets: boolean;
  readonly latticeX: FootLattice;
  readonly latticeY: FootLattice;
}

export const DEFAULT_SOCKET_CELL_PLAN: SocketCellPlan = {
  halfSockets: false,
  latticeX: 'grid',
  latticeY: 'grid',
};

/**
 * A fractional axis ignores the `half` lattice.
 *
 * Such an axis already carries a half cell, and `fractionalEdge` decides which
 * end it sits on — which covers BOTH placements on its own ('end' seats on-grid,
 * 'start' seats half-offset). The lattice can only add a layout that seats at
 * one of them and perches at the other, and `computeMatchedFootLattice`
 * deliberately skips fractional axes, so nothing would warn about it.
 */
function axisLattice(lattice: FootLattice | undefined, units: number): FootLattice {
  return lattice === 'half' && !isFractional(units) ? 'half' : 'grid';
}

/**
 * Fold the base settings, the bin's size and its mask into the plan the socket
 * walk consumes.
 *
 * `halfSockets` overrides both lattices: uniform 0.5u feet already seat at
 * either offset, so a lattice choice on top would only cost feet.
 *
 * A partial `cellMask` also forces `grid`. The mask is authored against the
 * standard grid, and the `half` lattice moves every interior boundary half a
 * unit off it — the mask's fill test would then straddle two authored cells and
 * silently drop feet along an inner corner. The UI says so rather than offering
 * a lattice that would not be honoured.
 */
export function resolveSocketCellPlan(
  halfSockets: boolean,
  latticeX: FootLattice | undefined,
  latticeY: FootLattice | undefined,
  mask: CellMask | undefined,
  gridW: number,
  gridD: number
): SocketCellPlan {
  if (halfSockets) return { halfSockets: true, latticeX: 'grid', latticeY: 'grid' };
  if (isPartialMask(mask)) return DEFAULT_SOCKET_CELL_PLAN;
  return {
    halfSockets: false,
    latticeX: axisLattice(latticeX, gridW),
    latticeY: axisLattice(latticeY, gridD),
  };
}

/**
 * Smallest printable edge foot, in mm. A fractional bin whose trailing strip is
 * narrower than this drops the foot entirely (flat bottom there) rather than
 * emit a degenerate sliver. Shares the project-wide printable-tile floor so it
 * can't drift from the baseplate over-tile rule.
 */
export const MIN_FOOT_TILE_MM = OVER_TILE_MIN_MARGIN_MM;

/**
 * Which side a fractional (half-unit) foot column/row sits on. `'end'` (default)
 * places it at the positive coordinate side; `'start'` at the negative side.
 */
export interface FractionalEdge {
  readonly x: 'start' | 'end';
  readonly y: 'start' | 'end';
}

export const DEFAULT_FRACTIONAL_EDGE: FractionalEdge = { x: 'end', y: 'end' };

/**
 * How the unmasked socket walk splits each axis. The overhang frame reads the
 * same options, so its strips meet the main feet at the same seams.
 */
export function socketWalkOptions(
  gridUnitMm: GridUnitInput,
  plan: SocketCellPlan,
  fractionalEdge: FractionalEdge
): ForEachCellOptions {
  if (plan.halfSockets) return { halfSockets: true, gridUnitMm };
  const { x: unitX, y: unitY } = resolvePitch(gridUnitMm);
  return {
    gridUnitMm,
    fractional: true,
    edgeBandX: plan.latticeX === 'half',
    edgeBandY: plan.latticeY === 'half',
    minFractionUnitsX: MIN_FOOT_TILE_MM / unitX,
    minFractionUnitsY: MIN_FOOT_TILE_MM / unitY,
    fractionalEdgeX: fractionalEdge.x,
    fractionalEdgeY: fractionalEdge.y,
  };
}

/**
 * Which ribs of the underside lightweight floor a foot keeps. A rib that crosses
 * a half-unit side goes, but only on a bin with a fractional width or depth: the
 * half feet of a whole-unit bin keep both.
 */
export function undersideRibs(
  cell: CellInfo,
  gridW: number,
  gridD: number
): { readonly acrossWidth: boolean; readonly acrossDepth: boolean } {
  const trim = isFractional(gridW) || isFractional(gridD);
  return {
    acrossWidth: !trim || cell.widthUnits !== 0.5,
    acrossDepth: !trim || cell.depthUnits !== 0.5,
  };
}

/**
 * Walk the grid the same way `forEachCell` does, emitting the cells the base
 * grows a foot on.
 *
 * `halfSockets` halves every cell. Otherwise each axis takes its own lattice:
 * `grid` is full cells (plus the fractional edge cell), `half` is a 0.5u cell at
 * both rims with full cells between, which is what seats when the bin sits half
 * a unit off-grid on that axis.
 *
 * Independently of the plan, a 1u cell in a mask with mixed half-bin detail is
 * split into four 0.5u quarter-sub-cells so the foot follows the authored
 * shape. Uniform 1u cells stay one full socket; the trailing fractional fringe
 * (natural 0.5u cells from `decomposeCells`) is untouched.
 */
export function forEachSocketCell(
  gridW: number,
  gridD: number,
  mask: CellMask | undefined,
  gridUnitMm: GridUnitInput,
  plan: SocketCellPlan,
  callback: (cell: CellInfo) => void,
  fractionalEdge: FractionalEdge = DEFAULT_FRACTIONAL_EDGE
): void {
  const { x: unitX, y: unitY } = resolvePitch(gridUnitMm);

  if (plan.halfSockets) {
    // Uniform 0.5u feet on every axis, so the grid is symmetric and
    // `fractionalEdge` has no foot to reposition — intentionally omitted (the
    // UI hides the edge controls in this mode).
    forEachCell(gridW, gridD, callback, { halfSockets: true, gridUnitMm });
    return;
  }

  const totalW_mm = gridW * unitX;
  const totalD_mm = gridD * unitY;

  const needsPerCellSplit = mask !== undefined && isPartialMask(mask) && hasHalfBinDetail(mask);

  if (!needsPerCellSplit) {
    // Fractional feet: a non-0.5 trailing dimension (e.g. 1.7u) gets a clipped
    // edge foot matching the true footprint instead of snapping to a half cell.
    // Backward-safe — multiples of 0.5 decompose identically. Sub-threshold
    // slivers are dropped (flat bottom), mirroring the over-tile baseplate. The
    // physical drop threshold (MIN_FOOT_TILE_MM) maps to a different grid-unit
    // count per axis under a non-square pitch.
    forEachCell(gridW, gridD, callback, socketWalkOptions(gridUnitMm, plan, fractionalEdge));
    return;
  }

  forEachCell(
    gridW,
    gridD,
    (cell) => {
      // Fractional-edge cells (0.5u) are already half-cells; emit them as-is.
      if (cell.widthUnits !== 1 || cell.depthUnits !== 1) {
        callback(cell);
        return;
      }

      // Map cell center back to bottom-left of the mask region (in grid units).
      const leftUnit = (cell.centerX + totalW_mm / 2 - unitX / 2) / unitX;
      const bottomUnit = (cell.centerY + totalD_mm / 2 - unitY / 2) / unitY;

      // A 1u cell is "mixed" when its 1u mask region is neither fully
      // filled nor fully empty. Uniform-filled emits one full socket;
      // uniform-empty is caught by the outer `cellInMask` filter.
      if (isRegionFilled(mask, leftUnit, bottomUnit, 1, 1)) {
        callback(cell);
        return;
      }

      // Split into four 0.5u quarter-sub-cells. The outer cellInMask check
      // filters empty quarters so only filled half-cells produce sockets.
      const qx = unitX / 4;
      const qy = unitY / 4;
      for (const [dx, dy] of [
        [-qx, -qy],
        [qx, -qy],
        [-qx, qy],
        [qx, qy],
      ] as const) {
        callback({
          widthUnits: 0.5,
          depthUnits: 0.5,
          centerX: cell.centerX + dx,
          centerY: cell.centerY + dy,
        });
      }
    },
    { gridUnitMm, fractionalEdgeX: fractionalEdge.x, fractionalEdgeY: fractionalEdge.y }
  );
}
/**
 * The socket cells this bin actually grows a foot on — {@link forEachSocketCell}
 * with the cell-mask filter applied.
 *
 * Shared with the floor pattern, whose holes must exit through a foot's
 * flat underside rather than its baseplate-mating taper; it therefore needs the
 * same cell list the socket is built from, not a re-derivation of it.
 */
export function filledSocketCells(
  gridW: number,
  gridD: number,
  mask: CellMask | undefined,
  gridUnitMm: GridUnitInput,
  plan: SocketCellPlan,
  fractionalEdge: FractionalEdge = DEFAULT_FRACTIONAL_EDGE
): CellInfo[] {
  const usingMask = isPartialMask(mask);
  const { x: unitX, y: unitY } = resolvePitch(gridUnitMm);
  const totalW_mm = gridW * unitX;
  const totalD_mm = gridD * unitY;

  const cells: CellInfo[] = [];
  forEachSocketCell(
    gridW,
    gridD,
    mask,
    gridUnitMm,
    plan,
    (cell) => {
      if (usingMask) {
        const leftUnit = (cell.centerX + totalW_mm / 2 - (cell.widthUnits * unitX) / 2) / unitX;
        const bottomUnit = (cell.centerY + totalD_mm / 2 - (cell.depthUnits * unitY) / 2) / unitY;
        if (!isRegionFilled(mask, leftUnit, bottomUnit, cell.widthUnits, cell.depthUnits)) return;
      }
      cells.push(cell);
    },
    fractionalEdge
  );
  return cells;
}

/**
 * The foot cells under a bin's overhang: the "frame" around the nominal grid
 * (see {@link frameCells}), with strips narrower than the printable threshold
 * dropped. Under `halfSockets` the frame is cut at the same half-unit seams as
 * the main feet, and a strip wider than half a unit starts with a true half
 * cell, so each foot seats in a half-grid baseplate's margin pocket.
 *
 * Framed from the overhang at the *base* ({@link overhangBaseSides}), not the
 * rim: on a tapered wall the two differ by the flare, and feet laid out to the
 * rim would jut past the wall above them into open air.
 */
export function overhangFootCells(
  gridW: number,
  gridD: number,
  overhang: ResolvedOverhang,
  gridUnitMm: GridUnitInput,
  plan: SocketCellPlan,
  fractionalEdge: FractionalEdge = DEFAULT_FRACTIONAL_EDGE
): CellInfo[] {
  if (!hasOverhang(overhang)) return [];
  const walk = socketWalkOptions(gridUnitMm, plan, fractionalEdge);
  return frameCells(
    gridW,
    gridD,
    overhangBaseSides(overhang),
    gridUnitMm,
    MIN_FOOT_TILE_MM,
    plan.halfSockets,
    false,
    { ...walk, halfNominal: plan.halfSockets }
  );
}

/** Whether no cell of a bin is wide enough for a foot: the worker throws on one with a socket. */
export function tooNarrowForFeet(
  params: Pick<
    BinParams,
    | 'width'
    | 'depth'
    | 'gridUnitMm'
    | 'gridUnitMmY'
    | 'base'
    | 'cellMask'
    | 'fractionalEdgeX'
    | 'fractionalEdgeY'
  >
): boolean {
  const { width, depth, cellMask, gridUnitMm, gridUnitMmY = gridUnitMm, base } = params;
  const plan = resolveSocketCellPlan(
    base.halfSockets,
    base.footLatticeX,
    base.footLatticeY,
    cellMask,
    width,
    depth
  );
  const edge = { x: params.fractionalEdgeX, y: params.fractionalEdgeY };
  const pitch = { x: gridUnitMm, y: gridUnitMmY };
  return filledSocketCells(width, depth, cellMask, pitch, plan, edge).length === 0;
}
