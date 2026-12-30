import { describe, it, expect } from 'vitest';
import { gridUnits } from '@gridfinity/branded-types';
import {
  countConnectorKeys,
  countOuterSlotKeys,
  computeSeamJunctions,
  marginSeamsHaveKeyRoom,
  someSplitSeamHasNoRoom,
  splitSeamsHaveNoRoom,
} from './connectorKeys';
import { computeBaseplateTiling } from './splitPlanner';
import type { ResolvedBaseplateParams } from '@/shared/types/bin';

function makeParams(overrides: Partial<ResolvedBaseplateParams> = {}): ResolvedBaseplateParams {
  return {
    width: 6,
    depth: 4,
    gridUnitMm: 42,
    magnetHoles: false,
    magnetDiameter: 6.5,
    magnetDepth: 2,
    paddingLeft: 0,
    paddingRight: 0,
    paddingFront: 0,
    paddingBack: 0,
    fractionalEdgeX: 'end',
    fractionalEdgeY: 'end',
    ...overrides,
  };
}

describe('countConnectorKeys', () => {
  it('returns 0 when connectors are off', () => {
    const params = makeParams({ width: 18, depth: 12, connectorStyle: 'dovetailKey' });
    const tiling = computeBaseplateTiling(params, 256);
    expect(tiling.isSplit).toBe(true);
    expect(countConnectorKeys(tiling, params)).toBe(0);
  });

  it('returns 0 for dovetail style even with connectors on', () => {
    const params = makeParams({ width: 18, depth: 12, connectorNubs: true });
    const tiling = computeBaseplateTiling(params, 256);
    expect(countConnectorKeys(tiling, params)).toBe(0);
  });

  it('returns 0 when the baseplate is not split', () => {
    const params = makeParams({
      width: 4,
      depth: 4,
      connectorNubs: true,
      connectorStyle: 'dovetailKey',
    });
    const tiling = computeBaseplateTiling(params, 256);
    expect(tiling.isSplit).toBe(false);
    expect(countConnectorKeys(tiling, params)).toBe(0);
  });

  it('counts each interior seam junction exactly once', () => {
    const params = makeParams({
      width: 18,
      depth: 12,
      connectorNubs: true,
      connectorStyle: 'dovetailKey',
    });
    const tiling = computeBaseplateTiling(params, 256);

    // Derive the expected count independently: sum of interior cell boundaries
    // along every right + back join edge across all pieces.
    let expected = 0;
    for (const p of tiling.pieces) {
      if (p.edges.right === 'join') expected += Math.max(0, Math.ceil(p.depthUnits) - 1);
      if (p.edges.back === 'join') expected += Math.max(0, Math.ceil(p.widthUnits) - 1);
    }

    expect(countConnectorKeys(tiling, params)).toBe(expected);
    expect(countConnectorKeys(tiling, params)).toBeGreaterThan(0);
  });

  it('matches a hand-computed 2×1 split (single vertical seam)', () => {
    // A wide, shallow plate that splits into exactly two columns sharing one
    // vertical seam. The seam spans the full depth; junctions = interior depth
    // cell boundaries of each shared row.
    const params = makeParams({
      width: 12,
      depth: 3,
      connectorNubs: true,
      connectorStyle: 'dovetailKey',
    });
    const tiling = computeBaseplateTiling(params, 256);

    const rightJoinPieces = tiling.pieces.filter((p) => p.edges.right === 'join');
    const backJoinPieces = tiling.pieces.filter((p) => p.edges.back === 'join');
    const expected =
      rightJoinPieces.reduce((n, p) => n + Math.max(0, Math.ceil(p.depthUnits) - 1), 0) +
      backJoinPieces.reduce((n, p) => n + Math.max(0, Math.ceil(p.widthUnits) - 1), 0);

    expect(countConnectorKeys(tiling, params)).toBe(expected);
  });
});

describe('countOuterSlotKeys', () => {
  const count = (overrides: Partial<ResolvedBaseplateParams>): number =>
    countOuterSlotKeys(
      makeParams({
        connectorNubs: true,
        connectorStyle: 'dovetailKey',
        connectorSlotsAllEdges: true,
        ...overrides,
      })
    );

  it.each([
    ['a 6 by 6 plate', { width: 6, depth: 6 }, 10],
    ['a 5 by 4 plate', { width: 5, depth: 4 }, 7],
    ['a 6 by 6 plate with a margin on the left', { width: 6, depth: 6, paddingLeft: 10 }, 8],
    ['a 1 by 1 plate', { width: 1, depth: 1 }, 0],
    ['a 5 by 4 plate with clips', { width: 5, depth: 4, connectorStyle: 'snapClip' }, 7],
  ] as const)('is half of the slots of %s, rounded up', (_name, overrides, keys) => {
    expect(count(overrides)).toBe(keys);
  });

  it('is 0 when the plate cuts no outer slot', () => {
    expect(count({ connectorSlotsAllEdges: false })).toBe(0);
    expect(count({ connectorNubs: false })).toBe(0);
    expect(count({ connectorStyle: 'puzzle' })).toBe(0);
    const outline = {
      vertices: [
        { x: 0, y: 0 },
        { x: 252, y: 0 },
        { x: 0, y: 168 },
      ],
    };
    expect(count({ outline })).toBe(0);
  });

  it('is 0 for clips on a plate that is too thin, which still takes keys', () => {
    expect(count({ connectorStyle: 'snapClip', lowProfileBase: true })).toBe(0);
    expect(count({ lowProfileBase: true })).toBe(8);
  });

  it('leaves out the side that a detached margin covers', () => {
    const detached = { width: 6, depth: 6, paddingLeft: 10, detachMargins: true };
    expect(count(detached)).toBe(8);
    expect(count({ ...detached, detachMarginConnector: true })).toBe(8);
    expect(count({ ...detached, width: 4, depth: 4 })).toBe(5);
    expect(count({ ...detached, paddingRight: 10, paddingFront: 10, paddingBack: 10 })).toBe(0);
  });
});

describe('computeSeamJunctions', () => {
  it('returns [] unless dovetail key connectors are active', () => {
    const params = makeParams({ width: 18, depth: 12, connectorNubs: true });
    const tiling = computeBaseplateTiling(params, 256);
    expect(computeSeamJunctions(tiling, params)).toEqual([]);
  });

  it('count equals countConnectorKeys (single source of truth)', () => {
    const params = makeParams({
      width: 18,
      depth: 12,
      connectorNubs: true,
      connectorStyle: 'dovetailKey',
    });
    const tiling = computeBaseplateTiling(params, 256);
    expect(computeSeamJunctions(tiling, params).length).toBe(countConnectorKeys(tiling, params));
  });

  it('places junctions in the centered frame, on seam lines, with correct axis', () => {
    const params = makeParams({
      width: 18,
      depth: 12,
      connectorNubs: true,
      connectorStyle: 'dovetailKey',
    });
    const tiling = computeBaseplateTiling(params, 256);
    const junctions = computeSeamJunctions(tiling, params);
    expect(junctions.length).toBeGreaterThan(0);

    const g = params.gridUnitMm;
    const halfW = (tiling.totalWidthUnits * g) / 2;
    const halfD = (tiling.totalDepthUnits * g) / 2;

    // Every junction sits inside the centered baseplate bounds.
    for (const j of junctions) {
      expect(j.xMm).toBeGreaterThanOrEqual(-halfW);
      expect(j.xMm).toBeLessThanOrEqual(halfW);
      expect(j.yMm).toBeGreaterThanOrEqual(-halfD);
      expect(j.yMm).toBeLessThanOrEqual(halfD);
    }

    // x-axis junctions lie on a vertical seam: their X is an interior grid line
    // (a multiple of the grid unit offset from the left edge, not the outer edge).
    for (const j of junctions.filter((k) => k.axis === 'x')) {
      const fromLeft = j.xMm + halfW;
      expect(Math.abs(fromLeft - Math.round(fromLeft / g) * g)).toBeLessThan(1e-6);
      expect(fromLeft).toBeGreaterThan(0);
      expect(fromLeft).toBeLessThan(2 * halfW);
    }
  });
});

describe('keyed margin seams (issue #2866)', () => {
  /** Left/right padding only ⇒ they run long and carry the seam connector. */
  const detached = (overrides: Partial<ResolvedBaseplateParams> = {}): ResolvedBaseplateParams =>
    makeParams({
      width: 18,
      depth: 12,
      paddingLeft: 12,
      paddingRight: 12,
      detachMargins: true,
      detachMarginConnector: true,
      connectorNubs: true,
      connectorStyle: 'dovetailKey',
      ...overrides,
    });

  /** Junctions that sit on an outer grid edge — i.e. on a body↔rail seam. */
  function marginJunctions(
    params: ResolvedBaseplateParams
  ): ReturnType<typeof computeSeamJunctions> {
    const tiling = computeBaseplateTiling(params, 256);
    const halfW = (tiling.totalWidthUnits * params.gridUnitMm) / 2;
    return computeSeamJunctions(tiling, params).filter(
      (j) => Math.abs(Math.abs(j.xMm) - halfW) < 1e-6
    );
  }

  it('seats a key on every interior boundary of each long rail', () => {
    const params = detached();
    const tiling = computeBaseplateTiling(params, 256);
    const longRails = (tiling.margins ?? []).filter((m) => m.role === 'long' && m.seamConnector);
    expect(longRails.length, 'left+right rails, one segment per row').toBeGreaterThan(0);

    // One key per interior cell boundary of each rail's mating wall.
    const expected = longRails.reduce((sum, m) => {
      const units = m.seamConnector?.cellUnits ?? 0;
      const cells = Math.floor(units) + (units % 1 >= 0.5 ? 1 : 0);
      return sum + Math.max(0, cells - 1);
    }, 0);
    expect(marginJunctions(params).length).toBe(expected);
  });

  it('places them on the body grid edge, spanning across the seam', () => {
    const params = detached();
    const tiling = computeBaseplateTiling(params, 256);
    const halfW = (tiling.totalWidthUnits * params.gridUnitMm) / 2;
    const junctions = marginJunctions(params);
    expect(junctions.length).toBeGreaterThan(0);
    for (const j of junctions) {
      // Detached sides print padding-free, so the body wall is the grid edge.
      expect(Math.abs(j.xMm)).toBeCloseTo(halfW, 6);
      // A left/right rail seam runs along Y, so the key spans X.
      expect(j.axis).toBe('x');
      // On an interior cell boundary of the mating wall, never a corner. The rail
      // runs along Y, so measure with the DEPTH pitch.
      const gy = params.gridUnitMmY ?? params.gridUnitMm;
      const fromFront = j.yMm + (tiling.totalDepthUnits * gy) / 2;
      expect(Math.abs(fromFront - Math.round(fromFront / gy) * gy)).toBeLessThan(1e-6);
      expect(fromFront).toBeGreaterThan(0);
      expect(fromFront).toBeLessThan(tiling.totalDepthUnits * gy);
    }
  });

  it('needs the connector opted in and the key style selected', () => {
    expect(marginJunctions(detached({ detachMarginConnector: false })).length).toBe(0);
    expect(marginJunctions(detached({ detachMargins: false })).length).toBe(0);
    // A tongued seam needs no separate part; a snap-clip seam stays friction-fit.
    expect(marginJunctions(detached({ connectorStyle: 'puzzle' })).length).toBe(0);
    expect(marginJunctions(detached({ connectorStyle: 'snapClip' })).length).toBe(0);
  });

  it('keys an unsplit plate whose margins detach', () => {
    // No split seams at all, so every key comes from the body↔rail seams — and the
    // rail seam is gated independently of split-piece connectors, so
    // `connectorNubs: false` must still produce them.
    const params = detached({ width: 4, depth: 4, connectorNubs: false });
    const tiling = computeBaseplateTiling(params, 256);
    expect(tiling.isSplit).toBe(false);
    expect(countConnectorKeys(tiling, params)).toBe(marginJunctions(params).length);
    expect(countConnectorKeys(tiling, params)).toBeGreaterThan(0);
  });

  it('converts a left/right rail with the DEPTH pitch on a non-square grid', () => {
    // `seamConnector.cellUnits` counts cells along the rail's running axis — Y for
    // a left/right rail — so a non-square plate has to convert it with the Y
    // pitch. Using the X pitch put the keys where the grooves aren't.
    const gridUnitMmY = 22;
    const params = detached({ gridUnitMmY, depth: 8 });
    const tiling = computeBaseplateTiling(params, 256);
    const halfD = (tiling.totalDepthUnits * gridUnitMmY) / 2;

    for (const j of marginJunctions(params)) {
      // Every key must land on an interior cell boundary of the DEPTH axis.
      const fromFront = j.yMm + halfD;
      const cells = fromFront / gridUnitMmY;
      expect(Math.abs(cells - Math.round(cells)), `y=${j.yMm}`).toBeLessThan(1e-6);
      expect(fromFront).toBeGreaterThan(0);
      expect(fromFront).toBeLessThan(2 * halfD);
    }
  });

  it('keys a short rail as well as the long ones (#4921)', () => {
    // Back runs long, so the left rail is short: one row of four cells.
    const params = makeParams({
      paddingLeft: 12,
      paddingBack: 12,
      detachMargins: true,
      detachMarginConnector: true,
      connectorNubs: true,
      connectorStyle: 'dovetailKey',
    });
    const tiling = computeBaseplateTiling(params, 256);
    expect(tiling.margins.find((m) => m.side === 'left')?.role).toBe('short');
    const halfW = (tiling.totalWidthUnits * params.gridUnitMm) / 2;
    const left = computeSeamJunctions(tiling, params).filter((j) => Math.abs(j.xMm + halfW) < 1e-6);
    expect(left.map((j) => j.yMm)).toEqual([-42, 0, 42]);
  });

  it('places split-seam keys on the depth pitch too (non-square)', () => {
    const gridUnitMmY = 22;
    const params = makeParams({
      width: 18,
      depth: 18,
      gridUnitMmY,
      connectorNubs: true,
      connectorStyle: 'dovetailKey',
    });
    const tiling = computeBaseplateTiling(params, 256);
    const halfD = (tiling.totalDepthUnits * gridUnitMmY) / 2;
    const vertical = computeSeamJunctions(tiling, params).filter((j) => j.axis === 'x');
    expect(vertical.length).toBeGreaterThan(0);
    for (const j of vertical) {
      const cells = (j.yMm + halfD) / gridUnitMmY;
      expect(Math.abs(cells - Math.round(cells)), `y=${j.yMm}`).toBeLessThan(1e-6);
    }
  });

  it('counts margin keys on top of the split-seam keys', () => {
    const params = detached();
    const tiling = computeBaseplateTiling(params, 256);
    const splitOnly = computeBaseplateTiling({ ...params, detachMarginConnector: false }, 256);
    const splitKeys = countConnectorKeys(splitOnly, {
      ...params,
      detachMarginConnector: false,
    });
    expect(countConnectorKeys(tiling, params)).toBe(splitKeys + marginJunctions(params).length);
  });
});

describe('shaped-plate seam gating (#3163)', () => {
  it('skips the junctions the planner gated off a crossed seam', () => {
    const U = 42;
    // Diagonal chamfer across the top-right quadrant (x + y = 12u): the seams
    // into B2 stay joined but lose their junction nearest the diagonal.
    const chamfer = {
      vertices: [
        { x: 0, y: 0 },
        { x: 8 * U, y: 0 },
        { x: 8 * U, y: 4 * U },
        { x: 4 * U, y: 8 * U },
        { x: 0, y: 8 * U },
      ],
    };
    const params = makeParams({
      width: 8,
      depth: 8,
      connectorNubs: true,
      connectorStyle: 'dovetailKey',
      outline: chamfer,
    });
    const tiling = computeBaseplateTiling(params, 4.5 * U);
    const junctions = computeSeamJunctions(tiling, params);
    // 12 ungated junctions minus the two the diagonal crosses (y = 126 on the
    // vertical seam, x = 126 on the horizontal one).
    expect(junctions).toHaveLength(10);
    const verticalSeam = junctions
      .filter((j) => j.axis === 'x' && Math.abs(j.xMm) < 1e-6)
      .map((j) => j.yMm)
      .sort((a, b) => a - b);
    expect(verticalSeam).toEqual([-126, -84, -42, 42, 84]);
  });
});

describe('splitSeamsHaveNoRoom', () => {
  const tilingFor = (overrides: Partial<ResolvedBaseplateParams>) =>
    computeBaseplateTiling(makeParams({ connectorNubs: true, ...overrides }), 256);

  it('is true when every seam is one cell long', () => {
    const tiling = tilingFor({ width: 12, depth: 1 });
    expect(tiling.isSplit).toBe(true);
    expect(splitSeamsHaveNoRoom(tiling)).toBe(true);
  });

  it('is true when every seam is a half cell long', () => {
    expect(splitSeamsHaveNoRoom(tilingFor({ width: 12, depth: 0.5 }))).toBe(true);
  });

  it('is false once a seam is two cells long', () => {
    expect(splitSeamsHaveNoRoom(tilingFor({ width: 12, depth: 2 }))).toBe(false);
  });

  it('is false when a seam is one and a half cells long', () => {
    expect(splitSeamsHaveNoRoom(tilingFor({ width: 12, depth: 1.5 }))).toBe(false);
  });

  it('is false when the plate is not split', () => {
    const tiling = tilingFor({ width: 4, depth: 1 });
    expect(tiling.isSplit).toBe(false);
    expect(splitSeamsHaveNoRoom(tiling)).toBe(false);
  });
});

describe('marginSeamsHaveKeyRoom', () => {
  // 189 mm bed: an 8-cell row splits into two 4-cell pieces.
  const railsFor = (overrides: Partial<ResolvedBaseplateParams>) =>
    computeBaseplateTiling(
      makeParams({
        width: 8,
        depth: 1,
        connectorNubs: true,
        detachMargins: true,
        detachMarginConnector: true,
        ...overrides,
      }),
      4.5 * 42
    );

  it('is true when a rail runs along a piece more than one cell long', () => {
    const tiling = railsFor({ paddingFront: 10, paddingBack: 10 });
    expect(splitSeamsHaveNoRoom(tiling)).toBe(true);
    expect(marginSeamsHaveKeyRoom(tiling)).toBe(true);
  });

  it('is false when every rail runs along a single cell', () => {
    expect(marginSeamsHaveKeyRoom(railsFor({ paddingLeft: 10, paddingRight: 10 }))).toBe(false);
  });

  it('is false with no detached rail', () => {
    expect(marginSeamsHaveKeyRoom(railsFor({ detachMargins: false }))).toBe(false);
  });
});

describe('someSplitSeamHasNoRoom', () => {
  const tilingFor = (overrides: Partial<ResolvedBaseplateParams>) =>
    computeBaseplateTiling(makeParams({ connectorNubs: true, ...overrides }), 256);

  it('is true when one seam is one cell long and another is longer', () => {
    // Rows of 3 and 1: the back row's side seam is one cell, the others are not.
    const tiling = tilingFor({
      width: 8,
      depth: 4,
      splitOverride: { cols: [4, 4].map(gridUnits), rows: [3, 1].map(gridUnits) },
    });
    expect(splitSeamsHaveNoRoom(tiling)).toBe(false);
    expect(someSplitSeamHasNoRoom(tiling)).toBe(true);
  });

  it('is true when every seam is one cell long', () => {
    expect(someSplitSeamHasNoRoom(tilingFor({ width: 12, depth: 1 }))).toBe(true);
  });

  it('is false when every seam is longer than one cell', () => {
    expect(someSplitSeamHasNoRoom(tilingFor({ width: 12, depth: 2 }))).toBe(false);
  });
});
