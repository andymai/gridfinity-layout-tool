import { describe, it, expect } from 'vitest';
import { mm } from '@gridfinity/branded-types';
import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import type { StoredBaseplateParams } from '@/core/types';
import { buildFullParams } from '@/features/baseplate/utils/buildFullParams';
import { computeBaseplateTiling } from '@/features/baseplate/utils/splitPlanner';
import { buildFitCheckParts, fitCheckAvailable } from '@/features/baseplate/utils/fitCheck';

const STORED: StoredBaseplateParams = {
  ...DEFAULT_BASEPLATE_PARAMS,
  magnetHoles: true,
  magnetDiameter: mm(6.5),
  magnetDepth: mm(2.4),
  paddingLeft: mm(5),
  paddingRight: mm(7),
  paddingFront: mm(3),
  paddingBack: mm(4),
  connectorNubs: true,
  connectorStyle: 'dovetail',
  connectorFitOffset: 0.1,
  ecoPlate: true,
  cornerRadius: mm(4),
};

function resolve(width: number, depth: number, stored: StoredBaseplateParams = STORED) {
  return buildFullParams(stored, width, depth, 42, 'end', 'end', 0.4);
}

describe('buildFitCheckParts', () => {
  it('buildFitCheckParts returns a length strip and a width strip with the baseplate params', () => {
    const full = resolve(6, 4);
    const { width, length } = buildFitCheckParts(full);

    expect(width.params.width).toBe(6);
    expect(width.params.depth).toBe(1);
    expect(width.params.paddingLeft).toBe(5);
    expect(width.params.paddingRight).toBe(7);
    expect(width.params.paddingFront).toBe(0);
    expect(width.params.paddingBack).toBe(0);

    expect(length.params.width).toBe(1);
    expect(length.params.depth).toBe(4);
    expect(length.params.paddingFront).toBe(3);
    expect(length.params.paddingBack).toBe(4);
    expect(length.params.paddingLeft).toBe(0);
    expect(length.params.paddingRight).toBe(0);

    for (const strip of [width, length]) {
      expect(strip.pieces).toHaveLength(1);
      expect(strip.params.gridUnitMm).toBe(full.gridUnitMm);
      expect(strip.params.magnetHoles).toBe(true);
      expect(strip.params.magnetDiameter).toBe(full.magnetDiameter);
      expect(strip.params.magnetDepth).toBe(full.magnetDepth);
      expect(strip.params.connectorNubs).toBe(true);
      expect(strip.params.connectorStyle).toBe('dovetail');
      expect(strip.params.connectorFitOffset).toBe(0.1);
      expect(strip.params.ecoPlate).toBe(true);
      expect(strip.params.nozzleSizeMm).toBe(0.4);
      expect(strip.params.splitOverride).toBeUndefined();
    }

    expect(width.params.cornerRadii).toEqual({ tl: 0, tr: 0, bl: 4, br: 4 });
    expect(length.params.cornerRadii).toEqual({ tl: 4, tr: 0, bl: 4, br: 0 });
  });

  it('keeps a fractional edge on the axis the strip runs along', () => {
    const full = buildFullParams(STORED, 5.5, 3.5, 42, 'start', 'end', 0.4);
    const { width, length } = buildFitCheckParts(full);
    expect(width.params.width).toBe(5.5);
    expect(width.params.fractionalEdgeX).toBe('start');
    expect(length.params.depth).toBe(3.5);
    expect(length.params.fractionalEdgeY).toBe('end');
  });

  it('turns stacking and detached margins into a plain plate', () => {
    const full = resolve(6, 4, { ...STORED, detachMargins: true, detachMarginConnector: true });
    const { width } = buildFitCheckParts(full);
    expect(width.params.detachMargins).toBe(false);
    expect(width.params.detachMarginConnector).toBeUndefined();
    expect(width.params.stackPrint).toBeUndefined();
  });

  it('splits each strip on the split lines of the full plate', () => {
    const full = resolve(10, 8);
    const tiling = computeBaseplateTiling(full, 180, 180);
    expect(tiling.isSplit).toBe(true);

    const { width, length } = buildFitCheckParts(full, tiling);

    expect(width.pieces.map((p) => p.params.width)).toEqual(tiling.colSizes);
    expect(length.pieces.map((p) => p.params.depth)).toEqual(tiling.rowSizes);
    for (const piece of [...width.pieces, ...length.pieces]) {
      expect(piece.params.splitOverride).toBeUndefined();
      expect(piece.params.edges).toBeDefined();
    }
  });
});

describe('fitCheckAvailable', () => {
  it('is off when the drawer is under 2 cells in both directions', () => {
    expect(fitCheckAvailable(1, 1, false)).toBe(false);
    expect(fitCheckAvailable(1.5, 1.5, false)).toBe(false);
  });

  it('is on when one direction has 2 cells or more', () => {
    expect(fitCheckAvailable(2, 1, false)).toBe(true);
    expect(fitCheckAvailable(1, 6, false)).toBe(true);
  });

  it('is off for a shaped plate', () => {
    expect(fitCheckAvailable(6, 4, true)).toBe(false);
  });
});
