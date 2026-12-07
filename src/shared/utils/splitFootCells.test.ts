import { describe, expect, it } from 'vitest';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import type { DesignId } from '@/core/types';
import { binBedFit } from './binSplitFit';
import {
  binSplitCuts,
  binSplitPieces,
  placedBinSplitPieces,
  splitFootCells,
  binFootFacts,
  placedBinSplitGrid,
} from './splitFootCells';

describe('splitFootCells', () => {
  const params = { ...DEFAULT_BIN_PARAMS, width: 5.5, depth: 2 };

  it('is undefined unless the design cuts along grid lines', () => {
    expect(splitFootCells(params, 'x', 'equal')).toBeUndefined();
  });

  it('walks the feet from the fractional edge the design sets', () => {
    const grid = { ...params, splitMode: 'gridLines' as const };
    expect(splitFootCells({ ...grid, fractionalEdgeX: 'end' }, 'x', 'equal')).toEqual([
      1, 1, 1, 1, 1, 0.5,
    ]);
    expect(splitFootCells({ ...grid, fractionalEdgeX: 'start' }, 'x', 'equal')).toEqual([
      0.5, 1, 1, 1, 1, 1,
    ]);
  });

  it('cuts a 5-wide bin between feet on a 3-unit chunk', () => {
    const cuts = binSplitCuts(
      { ...DEFAULT_BIN_PARAMS, width: 5, depth: 2, gridUnitMm: 42, splitMode: 'gridLines' },
      { width: 3, depth: 2 },
      'equal'
    );
    expect(cuts.cutPlanesX).toEqual([21]);
    expect(cuts.totalPieceCount).toBe(2);
  });
});

describe('grid-line split edge cases', () => {
  const grid = { ...DEFAULT_BIN_PARAMS, splitMode: 'gridLines' as const, gridUnitMm: 42 };

  it('keeps a footless sliver after the feet even on a start edge', () => {
    // 5.1u: the 0.1u (4.2mm) strip is too thin for a foot, so the socket builder
    // drops it before reversing and the feet start at the near edge.
    const cells = splitFootCells(
      { ...grid, width: 5.1, depth: 2, fractionalEdgeX: 'start' },
      'x',
      'equal'
    );
    expect(cells?.slice(0, 5)).toEqual([1, 1, 1, 1, 1]);
    expect(cells?.[5]).toBeCloseTo(0.1, 9);
  });

  it('gives way to equal pieces rather than leave a hollow bin a wall-less middle piece', () => {
    // 9x9 on a 4.5u chunk: equal is 2x2, grid lines would be 3x3.
    const hollow = binSplitCuts(
      { ...grid, width: 9, depth: 9 },
      { width: 4.5, depth: 4.5 },
      'equal'
    );
    expect(hollow.totalPieceCount).toBe(4);
    expect(hollow.gridLinesGaveWay).toBe(true);
    const solid = binSplitCuts(
      { ...grid, width: 9, depth: 9, base: { ...grid.base, solid: true } },
      { width: 4.5, depth: 4.5 },
      'equal'
    );
    expect(solid.totalPieceCount).toBe(9);
    expect(solid.gridLinesGaveWay).toBe(false);
  });

  it('keeps grid lines when only one axis gains a piece', () => {
    const cuts = binSplitCuts({ ...grid, width: 9, depth: 4 }, { width: 4.5, depth: 4.5 }, 'equal');
    expect(cuts.totalPieceCount).toBe(3);
  });
});

const GRID_FACTS = {
  halfSockets: false,
  latticeX: 'grid',
  latticeY: 'grid',
  solid: false,
} as const;

describe('binFootFacts', () => {
  it('records the feet of a design cutting equal pieces too, for the app default', () => {
    expect(binFootFacts({ ...DEFAULT_BIN_PARAMS, width: 5, depth: 2 })).toEqual(GRID_FACTS);
  });

  it('records the resolved foot plan and whether the bin is solid', () => {
    const params = {
      ...DEFAULT_BIN_PARAMS,
      width: 5,
      depth: 2,
      splitMode: 'gridLines' as const,
      base: { ...DEFAULT_BIN_PARAMS.base, footLatticeX: 'half' as const },
    };
    expect(binFootFacts(params)).toEqual({
      halfSockets: false,
      latticeX: 'half',
      latticeY: 'grid',
      solid: false,
    });
  });
});

describe('binSplitPieces', () => {
  const shape = { width: 5, depth: 2, gridUnitMm: 42 };

  it('cuts equal pieces without grid facts', () => {
    expect(binSplitPieces(shape, { width: 3, depth: 2 })).toEqual({
      widths: [2.5, 2.5],
      depths: [2],
    });
  });

  it('cuts between feet with grid facts, where the export cuts', () => {
    const pieces = binSplitPieces({ ...shape, splitGrid: GRID_FACTS }, { width: 3, depth: 2 });
    expect(pieces).toEqual({ widths: [3, 2], depths: [2] });
    const params = { ...DEFAULT_BIN_PARAMS, ...shape, splitMode: 'gridLines' as const };
    expect(binSplitCuts(params, { width: 3, depth: 2 }, 'equal').cutPlanesX).toEqual([21]);
  });
});

describe('layout pieces from registry facts match the export cuts from params', () => {
  const base = { ...DEFAULT_BIN_PARAMS, gridUnitMm: 42, splitMode: 'gridLines' as const };
  const cases = [
    {
      name: 'a half foot at the start',
      params: { ...base, width: 5.5, depth: 2, fractionalEdgeX: 'start' as const },
      chunk: { width: 3, depth: 3 },
    },
    {
      name: 'a half lattice',
      params: {
        ...base,
        width: 7,
        depth: 2,
        base: { ...base.base, footLatticeX: 'half' as const },
      },
      chunk: { width: 4, depth: 3 },
    },
    {
      name: 'half sockets',
      params: { ...base, width: 5, depth: 5, base: { ...base.base, halfSockets: true } },
      chunk: { width: 3.5, depth: 3.5 },
    },
    {
      name: 'a solid 3x3',
      params: { ...base, width: 9, depth: 9, base: { ...base.base, solid: true } },
      chunk: { width: 4.5, depth: 4.5 },
    },
    {
      name: 'a hollow 3x3 that gives way',
      params: { ...base, width: 9, depth: 9 },
      chunk: { width: 4.5, depth: 4.5 },
    },
  ];

  it.each(cases)('$name', ({ params, chunk }) => {
    const splitGrid = binFootFacts(params);
    const pieces = placedBinSplitPieces(
      { width: params.width, depth: params.depth },
      chunk,
      {
        width: params.width,
        depth: params.depth,
        fractionalEdgeX: params.fractionalEdgeX,
        fractionalEdgeY: params.fractionalEdgeY,
        splitGrid,
        mode: params.splitMode,
      },
      { gridUnitMm: 42 },
      'equal'
    );
    const planes = (sizes: readonly number[], axis: number): number[] => {
      let at = 0;
      return sizes.slice(0, -1).map((s) => {
        at += s;
        return at * 42 - (axis * 42) / 2;
      });
    };
    const cuts = binSplitCuts(params, chunk, 'equal');
    expect(planes(pieces.widths, params.width)).toEqual(cuts.cutPlanesX);
    expect(planes(pieces.depths, params.depth)).toEqual(cuts.cutPlanesY);
    expect(pieces.widths.length * pieces.depths.length).toBe(cuts.totalPieceCount);
  });
});

describe('placedBinSplitPieces', () => {
  const units = { gridUnitMm: 42 };
  // A 5x2 design: its export cuts 3 + 2 along its width, from its left.
  const linked = { width: 5, depth: 2, splitGrid: GRID_FACTS, mode: 'gridLines' as const };

  it('cuts an unlinked bin into equal pieces', () => {
    const pieces = placedBinSplitPieces(
      { width: 5, depth: 2 },
      { width: 3, depth: 2 },
      undefined,
      units,
      'equal'
    );
    expect(pieces).toEqual({ widths: [2.5, 2.5], depths: [2] });
  });

  it('cuts a linked bin as its design does', () => {
    const pieces = placedBinSplitPieces(
      { width: 5, depth: 2 },
      { width: 3, depth: 2 },
      linked,
      units,
      'equal'
    );
    expect(pieces).toEqual({ widths: [3, 2], depths: [2] });
  });

  it('mirrors the pieces of a half-turned placement', () => {
    const pieces = placedBinSplitPieces(
      { width: 5, depth: 2, halfTurned: true },
      { width: 3, depth: 2 },
      linked,
      units,
      'equal'
    );
    expect(pieces).toEqual({ widths: [2, 3], depths: [2] });
  });

  it('plans a quarter-turned placement against the fit the export picks for the design', () => {
    // A 5x4 design on a 126x105mm bed: the export fits it as-is (3 x 2.5 units)
    // and cuts [3, 2] x [2, 2]. Placed turned as 4x5, the fit picked in the
    // drawer's frame swaps to 2.5 x 3 and would cut [2, 2, 1] x [2, 2].
    const turnedDesign = { width: 5, depth: 4, splitGrid: GRID_FACTS, mode: 'gridLines' as const };
    const fitFor = (size: {
      readonly width: number;
      readonly depth: number;
      readonly gridUnitMm: number;
      readonly gridUnitMmY?: number;
    }): { width: number; depth: number } => binBedFit(size, 126, 105).chunk;
    const placed = { width: 4, depth: 5 };
    const pieces = placedBinSplitPieces(
      placed,
      fitFor({ ...placed, gridUnitMm: 42 }),
      turnedDesign,
      units,
      'equal',
      fitFor
    );
    expect(pieces.widths.length * pieces.depths.length).toBe(4);
    expect(pieces).toEqual({ widths: [2, 2], depths: [3, 2] });
  });

  it('turns the pieces of a quarter-turned placement counterclockwise', () => {
    // Turned, the design's width runs front to back, its left at the front.
    const pieces = placedBinSplitPieces(
      { width: 2, depth: 5 },
      { width: 2, depth: 3 },
      linked,
      units,
      'equal'
    );
    expect(pieces).toEqual({ widths: [2], depths: [3, 2] });
  });

  it('reverses the design depth across a quarter-turned placement', () => {
    // A 2x5 design cuts 3 + 2 along its depth from its front; turned, its back
    // faces left, so the pieces read 2 + 3 from the left.
    const pieces = placedBinSplitPieces(
      { width: 5, depth: 2 },
      { width: 3, depth: 2 },
      { width: 2, depth: 5, splitGrid: GRID_FACTS, mode: 'gridLines' as const },
      units,
      'equal'
    );
    expect(pieces).toEqual({ widths: [2, 3], depths: [2] });
  });
});

describe('the app default', () => {
  const units = { gridUnitMm: 42 };
  const chunk = { width: 3, depth: 2 };
  const params = { ...DEFAULT_BIN_PARAMS, width: 5, depth: 2, gridUnitMm: 42 };

  it('cuts a design that makes no choice the way the app says', () => {
    expect(binSplitCuts(params, chunk, 'equal').cutPlanesX).toEqual([0]);
    expect(binSplitCuts(params, chunk, 'gridLines').cutPlanesX).toEqual([21]);
  });

  it("keeps a design's own choice over the app default", () => {
    expect(binSplitCuts({ ...params, splitMode: 'equal' }, chunk, 'gridLines').cutPlanesX).toEqual([
      0,
    ]);
    expect(binSplitCuts({ ...params, splitMode: 'gridLines' }, chunk, 'equal').cutPlanesX).toEqual([
      21,
    ]);
  });

  it('cuts a linked design with no choice, and a plain bin, along grid lines when the app says so', () => {
    const linked = { width: 5, depth: 2, splitGrid: binFootFacts(params) };
    expect(placedBinSplitPieces({ width: 5, depth: 2 }, chunk, linked, units, 'gridLines')).toEqual(
      {
        widths: [3, 2],
        depths: [2],
      }
    );
    const plain = placedBinSplitGrid({ width: 5, depth: 2 }, new Map(), {});
    expect(placedBinSplitPieces({ width: 5, depth: 2 }, chunk, plain, units, 'gridLines')).toEqual({
      widths: [3, 2],
      depths: [2],
    });
    expect(placedBinSplitPieces({ width: 5, depth: 2 }, chunk, plain, units, 'equal')).toEqual({
      widths: [2.5, 2.5],
      depths: [2],
    });
  });

  it('cuts a linked design the registry holds no feet for into equal pieces', () => {
    const missing = placedBinSplitGrid(
      { width: 5, depth: 2, linkedDesignId: 'gone' as DesignId },
      new Map(),
      {}
    );
    expect(missing).toBeUndefined();
    expect(
      placedBinSplitPieces({ width: 5, depth: 2 }, chunk, missing, units, 'gridLines')
    ).toEqual({
      widths: [2.5, 2.5],
      depths: [2],
    });
  });
});
