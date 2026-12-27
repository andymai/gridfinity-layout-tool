import { describe, it, expect } from 'vitest';
import {
  extractBinDimensions,
  extractDesignDimensions,
  createBinSyncUpdate,
  onTopOf,
  standsTurned,
  partitionSyncableByLock,
  formatDimensions,
} from './syncOperations';
import type { Bin } from '@/core/types';
import { binId, layerId, categoryId, gridUnits, heightUnits } from '@/core/types';
import type { BinParams } from '@/shared/types/bin';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import type { SyncableDimensions } from '../types';

// Test helpers
function makeBin(overrides: Partial<Bin> = {}): Bin {
  return {
    id: binId('bin-1'),
    x: gridUnits(0),
    y: gridUnits(0),
    width: gridUnits(2),
    depth: gridUnits(3),
    height: heightUnits(4),
    layerId: layerId('layer-1'),
    category: categoryId('cat-1'),
    label: 'Test Bin',
    notes: 'Some notes',
    ...overrides,
  };
}

function makeDesignParams(overrides: Partial<BinParams> = {}): BinParams {
  return {
    ...DEFAULT_BIN_PARAMS,
    width: 2,
    depth: 3,
    height: 4,
    ...overrides,
  };
}

describe('syncOperations', () => {
  describe('extractBinDimensions', () => {
    it('extracts dimensions from bin', () => {
      const bin = makeBin({ width: gridUnits(2), depth: gridUnits(3), height: heightUnits(4) });
      const result = extractBinDimensions(bin);

      expect(result).toEqual({ width: 2, depth: 3, height: 4 });
    });

    it('handles fractional dimensions', () => {
      const bin = makeBin({
        width: gridUnits(2.5),
        depth: gridUnits(3.5),
        height: heightUnits(4),
      });
      const result = extractBinDimensions(bin);

      expect(result).toEqual({ width: 2.5, depth: 3.5, height: 4 });
    });

    it('only includes width, depth, height (not other bin properties)', () => {
      const bin = makeBin({
        id: binId('bin-1'),
        x: gridUnits(5),
        y: gridUnits(10),
        width: gridUnits(2),
        depth: gridUnits(3),
        height: heightUnits(4),
        label: 'My Label',
      });
      const result = extractBinDimensions(bin);

      expect(result).toEqual({ width: 2, depth: 3, height: 4 });
      expect(result).not.toHaveProperty('id');
      expect(result).not.toHaveProperty('x');
      expect(result).not.toHaveProperty('y');
      expect(result).not.toHaveProperty('label');
    });
  });

  describe('extractDesignDimensions', () => {
    it('extracts dimensions from design params', () => {
      const params = makeDesignParams({ width: 3, depth: 4, height: 5 });
      const result = extractDesignDimensions(params);

      expect(result).toEqual({ width: 3, depth: 4, height: 5 });
    });

    it('handles fractional dimensions', () => {
      const params = makeDesignParams({ width: 2.5, depth: 3.5, height: 4 });
      const result = extractDesignDimensions(params);

      expect(result).toEqual({ width: 2.5, depth: 3.5, height: 4 });
    });

    it('only includes dimensions (not other design properties)', () => {
      const params = makeDesignParams({
        width: 2,
        depth: 3,
        height: 4,
        style: 'slotted',
        wallThickness: 2,
      });
      const result = extractDesignDimensions(params);

      expect(result).toEqual({ width: 2, depth: 3, height: 4 });
      expect(result).not.toHaveProperty('style');
      expect(result).not.toHaveProperty('wallThickness');
    });
  });

  describe('createBinSyncUpdate', () => {
    it('creates update object with dimensions', () => {
      const dims: SyncableDimensions = { width: 3, depth: 4, height: 5 };
      const result = createBinSyncUpdate(dims);

      expect(result).toEqual({ width: 3, depth: 4, height: 5 });
    });

    it('returns Partial<Bin> type (can be spread into bin)', () => {
      const dims: SyncableDimensions = { width: 3, depth: 4, height: 5 };
      const result = createBinSyncUpdate(dims);

      const bin = makeBin();
      const updatedBin: Bin = { ...bin, ...result };

      expect(updatedBin.width).toBe(3);
      expect(updatedBin.depth).toBe(4);
      expect(updatedBin.height).toBe(5);
      // Other properties preserved
      expect(updatedBin.label).toBe('Test Bin');
    });
  });

  describe('formatDimensions', () => {
    it('formats integer dimensions', () => {
      const dims: SyncableDimensions = { width: 2, depth: 3, height: 4 };
      expect(formatDimensions(dims)).toBe('2×3×4');
    });

    it('formats fractional dimensions with one decimal place', () => {
      const dims: SyncableDimensions = { width: 2.5, depth: 3.5, height: 4 };
      expect(formatDimensions(dims)).toBe('2.5×3.5×4');
    });

    it('formats mixed integer and fractional dimensions', () => {
      const dims: SyncableDimensions = { width: 2, depth: 3.5, height: 4 };
      expect(formatDimensions(dims)).toBe('2×3.5×4');
    });

    it('handles small dimensions', () => {
      const dims: SyncableDimensions = { width: 0.5, depth: 0.5, height: 1 };
      expect(formatDimensions(dims)).toBe('0.5×0.5×1');
    });

    it('handles large dimensions', () => {
      const dims: SyncableDimensions = { width: 10, depth: 12, height: 8 };
      expect(formatDimensions(dims)).toBe('10×12×8');
    });
  });

  describe('partitionSyncableByLock', () => {
    it('keeps size-locked bins out of the syncable set', () => {
      const free = makeBin({ id: binId('free') });
      const locked = makeBin({ id: binId('locked'), locked: true });

      const result = partitionSyncableByLock([free, locked]);

      expect(result.syncable).toEqual([free]);
      expect(result.locked).toEqual([locked]);
    });

    it('treats an absent flag as syncable', () => {
      const bins = [makeBin({ id: binId('a') }), makeBin({ id: binId('b'), locked: false })];

      const result = partitionSyncableByLock(bins);

      expect(result.syncable).toHaveLength(2);
      expect(result.locked).toHaveLength(0);
    });
  });
});

describe('onTopOf', () => {
  const from = { width: 3, depth: 1, height: 3 };
  const now = { width: 4, depth: 1, height: 5 };

  it('keeps what the other resize did to the sides that this one leaves alone', () => {
    expect(onTopOf(now, from, { ...from, depth: 2 })).toEqual({ width: 4, depth: 2, height: 5 });
  });

  it('takes its own size for a side that both change', () => {
    expect(onTopOf(now, from, { ...from, width: 6 })).toEqual({ width: 6, depth: 1, height: 5 });
  });
});

describe('standsTurned', () => {
  const now = { width: 4, depth: 1 };
  const upright = { width: 3, depth: 1 };
  const across = { width: 1, depth: 3 };

  it.each([
    { name: 'a turn of the size now', placed: { width: 1, depth: 4 }, had: [], turned: true },
    { name: 'a size that nobody knows', placed: across, had: [], turned: false },
    { name: 'a turn of an earlier size', placed: across, had: [upright], turned: true },
    { name: 'an earlier size as designed', placed: upright, had: [upright], turned: false },
    { name: 'the newest of two fits', placed: across, had: [across, upright], turned: false },
  ])('reads $name', ({ placed, had, turned }) => {
    expect(standsTurned(placed, [now, ...had])).toBe(turned);
  });
});
