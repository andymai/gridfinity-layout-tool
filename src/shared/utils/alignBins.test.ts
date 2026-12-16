import { describe, it, expect } from 'vitest';
import { computeAlignedPositions } from './alignBins';
import { createTestBin } from '@/test/testUtils';
import { binId, gridUnits } from '@/core/types';
import { STAGING_ID } from '@/core/constants';

function makeBins(...defs: Array<{ id: string; x: number; y: number; w: number; d: number }>) {
  return defs.map((d) =>
    createTestBin({
      id: binId(d.id),
      x: gridUnits(d.x),
      y: gridUnits(d.y),
      width: gridUnits(d.w),
      depth: gridUnits(d.d),
    })
  );
}

describe('computeAlignedPositions', () => {
  it('returns empty when fewer than 2 selected bins', () => {
    const bins = makeBins({ id: 'a', x: 0, y: 0, w: 2, d: 2 });
    expect(computeAlignedPositions(bins, [binId('a')], 'left')).toEqual([]);
  });

  describe('align left', () => {
    it('moves bins to the leftmost x', () => {
      const bins = makeBins(
        { id: 'a', x: 1, y: 0, w: 2, d: 2 },
        { id: 'b', x: 5, y: 3, w: 2, d: 2 }
      );
      const results = computeAlignedPositions(bins, [binId('a'), binId('b')], 'left');

      expect(results).toHaveLength(2);
      expect(results[0]).toEqual({ binId: binId('a'), newX: 1, newY: 0 });
      expect(results[1]).toEqual({ binId: binId('b'), newX: 1, newY: 3 });
    });
  });

  describe('align right', () => {
    it('moves bins so right edges align to the rightmost right edge', () => {
      const bins = makeBins(
        { id: 'a', x: 0, y: 0, w: 2, d: 2 },
        { id: 'b', x: 6, y: 3, w: 3, d: 2 }
      );
      // rightmost right edge = 6+3 = 9
      const results = computeAlignedPositions(bins, [binId('a'), binId('b')], 'right');

      expect(results[0]).toEqual({ binId: binId('a'), newX: 7, newY: 0 });
      expect(results[1]).toEqual({ binId: binId('b'), newX: 6, newY: 3 });
    });
  });

  describe('align top', () => {
    it('moves bins so top edges (y+depth) align to the topmost top edge', () => {
      const bins = makeBins(
        { id: 'a', x: 0, y: 0, w: 2, d: 3 },
        { id: 'b', x: 3, y: 4, w: 2, d: 2 }
      );
      // topmost top = max(0+3, 4+2) = 6
      const results = computeAlignedPositions(bins, [binId('a'), binId('b')], 'top');

      expect(results[0]).toEqual({ binId: binId('a'), newX: 0, newY: 3 });
      expect(results[1]).toEqual({ binId: binId('b'), newX: 3, newY: 4 });
    });
  });

  describe('align bottom', () => {
    it('moves bins to the bottommost y', () => {
      const bins = makeBins(
        { id: 'a', x: 0, y: 2, w: 2, d: 2 },
        { id: 'b', x: 3, y: 5, w: 2, d: 2 }
      );
      const results = computeAlignedPositions(bins, [binId('a'), binId('b')], 'bottom');

      expect(results[0]).toEqual({ binId: binId('a'), newX: 0, newY: 2 });
      expect(results[1]).toEqual({ binId: binId('b'), newX: 3, newY: 2 });
    });
  });

  it('excludes staging bins', () => {
    const bins = [
      createTestBin({
        id: binId('a'),
        x: gridUnits(0),
        y: gridUnits(0),
        width: gridUnits(2),
        depth: gridUnits(2),
      }),
      createTestBin({
        id: binId('b'),
        x: gridUnits(5),
        y: gridUnits(0),
        width: gridUnits(2),
        depth: gridUnits(2),
      }),
      createTestBin({
        id: binId('staged'),
        x: gridUnits(0),
        y: gridUnits(0),
        width: gridUnits(1),
        depth: gridUnits(1),
        layerId: STAGING_ID,
      }),
    ];
    const results = computeAlignedPositions(
      bins,
      [binId('a'), binId('b'), binId('staged')],
      'left'
    );

    // Should only include 2 non-staging bins
    expect(results).toHaveLength(2);
    expect(results.map((r) => r.binId)).not.toContain(binId('staged'));
  });

  it('only includes bins that are in selectedIds', () => {
    const bins = makeBins(
      { id: 'a', x: 0, y: 0, w: 2, d: 2 },
      { id: 'b', x: 5, y: 0, w: 2, d: 2 },
      { id: 'c', x: 3, y: 4, w: 1, d: 1 }
    );
    // Only select a and b, not c
    const results = computeAlignedPositions(bins, [binId('a'), binId('b')], 'left');

    expect(results).toHaveLength(2);
    expect(results.map((r) => r.binId)).toEqual([binId('a'), binId('b')]);
  });
});
