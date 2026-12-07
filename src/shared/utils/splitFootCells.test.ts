import { describe, expect, it } from 'vitest';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import { binSplitCuts, splitFootCells } from './splitFootCells';

describe('splitFootCells', () => {
  const params = { ...DEFAULT_BIN_PARAMS, width: 5.5, depth: 2 };

  it('is undefined unless the design cuts along grid lines', () => {
    expect(splitFootCells(params, 'x')).toBeUndefined();
  });

  it('walks the feet from the fractional edge the design sets', () => {
    const grid = { ...params, splitMode: 'gridLines' as const };
    expect(splitFootCells({ ...grid, fractionalEdgeX: 'end' }, 'x')).toEqual([1, 1, 1, 1, 1, 0.5]);
    expect(splitFootCells({ ...grid, fractionalEdgeX: 'start' }, 'x')).toEqual([
      0.5, 1, 1, 1, 1, 1,
    ]);
  });

  it('cuts a 5-wide bin between feet on a 3-unit chunk', () => {
    const cuts = binSplitCuts(
      { ...DEFAULT_BIN_PARAMS, width: 5, depth: 2, gridUnitMm: 42, splitMode: 'gridLines' },
      { width: 3, depth: 2 }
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
    const cells = splitFootCells({ ...grid, width: 5.1, depth: 2, fractionalEdgeX: 'start' }, 'x');
    expect(cells?.slice(0, 5)).toEqual([1, 1, 1, 1, 1]);
    expect(cells?.[5]).toBeCloseTo(0.1, 9);
  });

  it('gives way to equal pieces rather than leave a hollow bin a wall-less middle piece', () => {
    // 9x9 on a 4.5u chunk: equal is 2x2, grid lines would be 3x3.
    const hollow = binSplitCuts({ ...grid, width: 9, depth: 9 }, { width: 4.5, depth: 4.5 });
    expect(hollow.totalPieceCount).toBe(4);
    expect(hollow.gridLinesGaveWay).toBe(true);
    const solid = binSplitCuts(
      { ...grid, width: 9, depth: 9, base: { ...grid.base, solid: true } },
      { width: 4.5, depth: 4.5 }
    );
    expect(solid.totalPieceCount).toBe(9);
    expect(solid.gridLinesGaveWay).toBe(false);
  });

  it('keeps grid lines when only one axis gains a piece', () => {
    const cuts = binSplitCuts({ ...grid, width: 9, depth: 4 }, { width: 4.5, depth: 4.5 });
    expect(cuts.totalPieceCount).toBe(3);
  });
});
