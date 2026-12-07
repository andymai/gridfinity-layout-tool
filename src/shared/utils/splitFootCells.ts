import type { BinParams } from '@/shared/types/bin';
import { decomposeAxis } from '@/shared/generation/cellDecomposition';
import { resolveSocketCellPlan } from '@/shared/generation/socketCellPlan';
import { MIN_PRINTABLE_TILE_MM } from '@/shared/generation/generatorConstants';
import { getSplitPieceSizes, getSplitPlanePositionsMm } from './splitPositions';

export type SplitFootCellsParams = Pick<
  BinParams,
  | 'width'
  | 'depth'
  | 'gridUnitMm'
  | 'gridUnitMmY'
  | 'base'
  | 'cellMask'
  | 'fractionalEdgeX'
  | 'fractionalEdgeY'
  | 'splitMode'
>;

/**
 * The foot widths a grid-line split may cut between, along one axis, walked as
 * the socket builder walks them (lattice, half sockets, fractional edge).
 * Undefined unless the design cuts along grid lines, which makes every split
 * helper fall back to equal pieces.
 *
 * A strip too thin for a foot is dropped before a `'start'` edge reverses the
 * run, as the socket builder drops it, so the feet start at the near edge and
 * the bare strip trails them. It is appended as a cell of its own: the cells
 * must sum to the axis.
 */
export function splitFootCells(
  params: SplitFootCellsParams,
  axis: 'x' | 'y'
): number[] | undefined {
  if (params.splitMode !== 'gridLines') return undefined;
  const plan = resolveSocketCellPlan(
    params.base.halfSockets,
    params.base.footLatticeX,
    params.base.footLatticeY,
    params.cellMask,
    params.width,
    params.depth
  );
  const x = axis === 'x';
  const size = x ? params.width : params.depth;
  const unitMm = x ? params.gridUnitMm : (params.gridUnitMmY ?? params.gridUnitMm);
  const cells = decomposeAxis(size, {
    halfSockets: plan.halfSockets,
    edgeBand: (x ? plan.latticeX : plan.latticeY) === 'half',
    fractional: true,
    minFractionUnits: MIN_PRINTABLE_TILE_MM / unitMm,
    fractionalEdge: x ? params.fractionalEdgeX : params.fractionalEdgeY,
  });
  const strip = size - cells.reduce((sum, c) => sum + c, 0);
  if (strip > 1e-6) cells.push(strip);
  return cells;
}

export interface BinSplitCuts {
  readonly cutPlanesX: number[];
  readonly cutPlanesY: number[];
  readonly totalPieceCount: number;
  /** The design asked for grid lines, but they would leave a wall-less middle piece. */
  readonly gridLinesGaveWay: boolean;
}

/**
 * Cut planes (mm, bin-centred) and piece count for `params` against `chunk`,
 * honouring the design's split mode. The one place the designer export, its
 * split preview and the layout ZIP get their cuts from.
 */
export function binSplitCuts(
  params: SplitFootCellsParams & Pick<BinParams, 'gridUnitMm' | 'gridUnitMmY'>,
  chunk: { readonly width: number; readonly depth: number }
): BinSplitCuts {
  const cuts = (cellsX?: readonly number[], cellsY?: readonly number[]): BinSplitCuts => ({
    cutPlanesX: getSplitPlanePositionsMm(params.width, chunk.width, params.gridUnitMm, cellsX),
    cutPlanesY: getSplitPlanePositionsMm(
      params.depth,
      chunk.depth,
      params.gridUnitMmY ?? params.gridUnitMm,
      cellsY
    ),
    totalPieceCount:
      getSplitPieceSizes(params.width, chunk.width, cellsX).length *
      getSplitPieceSizes(params.depth, chunk.depth, cellsY).length,
    gridLinesGaveWay: false,
  });
  const equal = cuts();
  if (params.splitMode !== 'gridLines') return equal;
  const grid = cuts(splitFootCells(params, 'x'), splitFootCells(params, 'y'));
  // A hollow bin's piece bounded by cuts on all four sides is only floor, and
  // the worker refuses to cut it. Grid lines can add the piece that makes one
  // (a 2x2 becoming a 3x3), so they give way when equal pieces avoid it.
  const walled = (c: BinSplitCuts): boolean => c.cutPlanesX.length < 2 || c.cutPlanesY.length < 2;
  if (!params.base.solid && !walled(grid) && walled(equal)) {
    return { ...equal, gridLinesGaveWay: true };
  }
  return grid;
}
