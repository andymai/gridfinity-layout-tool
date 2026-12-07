import type { BinParams } from '@/shared/types/bin';
import type { DesignId, DesignSplitGridFacts, FractionalEdge } from '@/core/types';
import { decomposeAxis } from '@/shared/generation/cellDecomposition';
import { resolveSocketCellPlan } from '@/shared/generation/socketCellPlan';
import { MIN_PRINTABLE_TILE_MM } from '@/shared/generation/generatorConstants';
import { isTurnedPlacement } from './placementTurn';
import { getSplitPieceSizes, type SplitMode } from './splitPositions';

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
 * What a split needs to know about a bin, whether it comes from the design's
 * params or from a layout's registry entry. `splitGrid` absent = equal pieces.
 */
export interface BinSplitShape {
  readonly width: number;
  readonly depth: number;
  readonly gridUnitMm: number;
  readonly gridUnitMmY?: number;
  readonly fractionalEdgeX?: FractionalEdge;
  readonly fractionalEdgeY?: FractionalEdge;
  readonly splitGrid?: DesignSplitGridFacts;
}

/** Piece sizes in grid units: widths from the left edge, depths from the front. */
export interface BinSplitPieces {
  readonly widths: readonly number[];
  readonly depths: readonly number[];
}

/** The design's own choice, or the app default when it makes none. */
export function resolveSplitMode(own: SplitMode | undefined, appDefault: SplitMode): SplitMode {
  return own ?? appDefault;
}

/** The feet of a plain layout bin, which has no design to say otherwise. */
export const PLAIN_BIN_FOOT_FACTS: DesignSplitGridFacts = {
  halfSockets: false,
  latticeX: 'grid',
  latticeY: 'grid',
  solid: false,
};

/**
 * The foot facts a grid-line cut reads, whatever the design's split mode: the
 * app default can turn grid lines on after the design was saved. The foot plan
 * is resolved here (mask, size and half sockets folded in), so a registry entry
 * can carry it and the layout cut where the export does.
 */
export function binFootFacts(params: SplitFootCellsParams): DesignSplitGridFacts {
  const plan = resolveSocketCellPlan(
    params.base.halfSockets,
    params.base.footLatticeX,
    params.base.footLatticeY,
    params.cellMask,
    params.width,
    params.depth
  );
  return {
    halfSockets: plan.halfSockets,
    latticeX: plan.latticeX,
    latticeY: plan.latticeY,
    solid: params.base.solid,
  };
}

function shapeOf(params: SplitFootCellsParams, appDefault: SplitMode): BinSplitShape {
  const gridLines = resolveSplitMode(params.splitMode, appDefault) === 'gridLines';
  return {
    width: params.width,
    depth: params.depth,
    gridUnitMm: params.gridUnitMm,
    gridUnitMmY: params.gridUnitMmY,
    fractionalEdgeX: params.fractionalEdgeX,
    fractionalEdgeY: params.fractionalEdgeY,
    splitGrid: gridLines ? binFootFacts(params) : undefined,
  };
}

/**
 * The foot widths along one axis, walked as the socket builder walks them.
 *
 * A strip too thin for a foot is dropped before a `'start'` edge reverses the
 * run, as the socket builder drops it, so the feet start at the near edge and
 * the bare strip trails them. It is appended as a cell of its own: the cells
 * must sum to the axis.
 */
function axisFootCells(shape: BinSplitShape, axis: 'x' | 'y'): number[] | undefined {
  const grid = shape.splitGrid;
  if (!grid) return undefined;
  const x = axis === 'x';
  const size = x ? shape.width : shape.depth;
  const unitMm = x ? shape.gridUnitMm : (shape.gridUnitMmY ?? shape.gridUnitMm);
  const cells = decomposeAxis(size, {
    halfSockets: grid.halfSockets,
    edgeBand: (x ? grid.latticeX : grid.latticeY) === 'half',
    fractional: true,
    minFractionUnits: MIN_PRINTABLE_TILE_MM / unitMm,
    fractionalEdge: x ? shape.fractionalEdgeX : shape.fractionalEdgeY,
  });
  const strip = size - cells.reduce((sum, c) => sum + c, 0);
  if (strip > 1e-6) cells.push(strip);
  return cells;
}

/**
 * The foot widths a grid-line split may cut between, along one axis.
 * Undefined unless the design, or the app default it follows, cuts along grid
 * lines.
 */
export function splitFootCells(
  params: SplitFootCellsParams,
  axis: 'x' | 'y',
  appDefault: SplitMode
): number[] | undefined {
  return axisFootCells(shapeOf(params, appDefault), axis);
}

/**
 * The pieces `shape` is cut into against `chunk`. The one partition every
 * surface draws and every export cuts.
 */
export function binSplitPieces(
  shape: BinSplitShape,
  chunk: { readonly width: number; readonly depth: number }
): BinSplitPieces {
  const { widths, depths } = planPieces(shape, chunk);
  return { widths, depths };
}

/** {@link binSplitPieces}, plus whether grid lines gave way to equal pieces. */
function planPieces(
  shape: BinSplitShape,
  chunk: { readonly width: number; readonly depth: number }
): BinSplitPieces & { readonly gridLinesGaveWay: boolean } {
  const equal: BinSplitPieces = {
    widths: getSplitPieceSizes(shape.width, chunk.width),
    depths: getSplitPieceSizes(shape.depth, chunk.depth),
  };
  if (!shape.splitGrid) return { ...equal, gridLinesGaveWay: false };
  const grid: BinSplitPieces = {
    widths: getSplitPieceSizes(shape.width, chunk.width, axisFootCells(shape, 'x')),
    depths: getSplitPieceSizes(shape.depth, chunk.depth, axisFootCells(shape, 'y')),
  };
  // A hollow bin's piece bounded by cuts on all four sides is only floor, and
  // the worker refuses to cut it. Grid lines can add the piece that makes one
  // (a 2x2 becoming a 3x3), so they give way when equal pieces avoid it.
  const walled = (p: BinSplitPieces): boolean => p.widths.length < 3 || p.depths.length < 3;
  if (!shape.splitGrid.solid && !walled(grid) && walled(equal)) {
    return { ...equal, gridLinesGaveWay: true };
  }
  return { ...grid, gridLinesGaveWay: false };
}

/** A design's own footprint and pitch, for fitting it to the bed as the export does. */
export interface DesignFrameSize {
  readonly width: number;
  readonly depth: number;
  readonly gridUnitMm: number;
  readonly gridUnitMmY?: number;
}

/** A linked design's facts as the layout holds them: its own footprint and its feet. */
export interface LinkedSplitGrid {
  readonly width: number;
  readonly depth: number;
  readonly fractionalEdgeX?: FractionalEdge;
  readonly fractionalEdgeY?: FractionalEdge;
  readonly splitGrid: DesignSplitGridFacts;
  /** The design's own split mode. Absent = it follows the app default. */
  readonly mode?: SplitMode;
}

/**
 * The split facts of a placed bin: its design's from the registry, standard feet
 * for a plain bin (its half foot on the drawer's fractional side), and none for
 * a linked design the registry holds no feet for, which cuts equal pieces.
 */
export function placedBinSplitGrid(
  bin: { readonly width: number; readonly depth: number; readonly linkedDesignId?: DesignId },
  linkedGrids: ReadonlyMap<DesignId, LinkedSplitGrid>,
  drawer: { readonly fractionalEdgeX?: FractionalEdge; readonly fractionalEdgeY?: FractionalEdge }
): LinkedSplitGrid | undefined {
  if (bin.linkedDesignId !== undefined) return linkedGrids.get(bin.linkedDesignId);
  return {
    width: bin.width,
    depth: bin.depth,
    fractionalEdgeX: drawer.fractionalEdgeX,
    fractionalEdgeY: drawer.fractionalEdgeY,
    splitGrid: PLAIN_BIN_FOOT_FACTS,
  };
}

/**
 * The pieces a placed bin is cut into, in the drawer's axes, as the layout
 * export cuts its design.
 *
 * The export cuts the design facing its own way, and a grid-line partition is
 * not symmetric (larger pieces first), so the pieces are planned in the
 * design's frame and turned into the placement's: a quarter turn is drawn
 * counterclockwise (the design's right faces the back), a half turn mirrors
 * both axes. A bin cutting equal pieces needs neither.
 *
 * `designChunk` is the export's fit for a quarter-turned placement: on a
 * rectangular bed, a tie between orientations keeps the first one tried, so
 * the fit picked for the design's own size need not be the placement's fit
 * turned. Without it, the placement's `chunk` is turned instead.
 */
export function placedBinSplitPieces(
  placed: { readonly width: number; readonly depth: number; readonly halfTurned?: boolean },
  chunk: { readonly width: number; readonly depth: number },
  linked: LinkedSplitGrid | undefined,
  units: { readonly gridUnitMm: number; readonly gridUnitMmY?: number },
  appDefault: SplitMode,
  designChunk?: (size: DesignFrameSize) => { readonly width: number; readonly depth: number }
): BinSplitPieces {
  if (!linked || resolveSplitMode(linked.mode, appDefault) !== 'gridLines') {
    return binSplitPieces({ width: placed.width, depth: placed.depth, ...units }, chunk);
  }
  const quarter = isTurnedPlacement(placed, linked);
  const unitY = units.gridUnitMmY ?? units.gridUnitMm;
  const shape: BinSplitShape = {
    width: quarter ? placed.depth : placed.width,
    depth: quarter ? placed.width : placed.depth,
    gridUnitMm: quarter ? unitY : units.gridUnitMm,
    gridUnitMmY: quarter ? units.gridUnitMm : unitY,
    fractionalEdgeX: linked.fractionalEdgeX,
    fractionalEdgeY: linked.fractionalEdgeY,
    splitGrid: linked.splitGrid,
  };
  const turnedChunk = (): { readonly width: number; readonly depth: number } =>
    designChunk
      ? designChunk({
          width: shape.width,
          depth: shape.depth,
          gridUnitMm: shape.gridUnitMm,
          gridUnitMmY: shape.gridUnitMmY,
        })
      : { width: chunk.depth, depth: chunk.width };
  const design = binSplitPieces(shape, quarter ? turnedChunk() : chunk);
  const reversed = (sizes: readonly number[]): number[] => [...sizes].reverse();
  // Counterclockwise: the design's width runs front to back, and its depth runs
  // right to left across the drawer.
  const turned: BinSplitPieces = quarter
    ? { widths: reversed(design.depths), depths: design.widths }
    : design;
  return placed.halfTurned
    ? { widths: reversed(turned.widths), depths: reversed(turned.depths) }
    : turned;
}

export interface BinSplitCuts {
  readonly cutPlanesX: number[];
  readonly cutPlanesY: number[];
  readonly totalPieceCount: number;
  /** The design asked for grid lines, but they would leave a wall-less middle piece. */
  readonly gridLinesGaveWay: boolean;
}

/** Interior cut planes for `sizes`, in mm, relative to the axis centre. */
function cutPlanesMm(sizes: readonly number[], axisUnits: number, unitMm: number): number[] {
  const planes: number[] = [];
  let at = 0;
  for (let i = 0; i < sizes.length - 1; i++) {
    at += sizes[i];
    planes.push(at * unitMm - (axisUnits * unitMm) / 2);
  }
  return planes;
}

/**
 * Cut planes (mm, bin-centred) and piece count for `params` against `chunk`,
 * honouring the design's split mode, or the app default it follows. The one
 * place the designer export, its split preview and the layout ZIP get their
 * cuts from.
 */
export function binSplitCuts(
  params: SplitFootCellsParams,
  chunk: { readonly width: number; readonly depth: number },
  appDefault: SplitMode
): BinSplitCuts {
  const { widths, depths, gridLinesGaveWay } = planPieces(shapeOf(params, appDefault), chunk);
  return {
    cutPlanesX: cutPlanesMm(widths, params.width, params.gridUnitMm),
    cutPlanesY: cutPlanesMm(depths, params.depth, params.gridUnitMmY ?? params.gridUnitMm),
    totalPieceCount: widths.length * depths.length,
    gridLinesGaveWay,
  };
}
