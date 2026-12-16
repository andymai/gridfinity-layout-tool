import { describe, it, expect } from 'vitest';
import {
  getBinsLinkedToDesign,
  getLinkedDesignIds,
  getLinkedBins,
  binMatchesDesign,
  resolveLinkedDesign,
  linkedDesignExists,
} from './linkageQueries';
import type { Bin } from '@/core/types';
import { binId, designId, layerId, categoryId, gridUnits, heightUnits } from '@/core/types';
import type { CustomBinRef } from '@/features/bin-designer';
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
    label: '',
    notes: '',
    ...overrides,
  };
}

function makeDesignRef(overrides: Partial<CustomBinRef> = {}): CustomBinRef {
  return {
    id: designId('design-1'),
    name: 'Test Design',
    width: 2,
    depth: 3,
    height: 4,
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('linkageQueries', () => {
  describe('getBinsLinkedToDesign', () => {
    it('returns bins linked to specified design', () => {
      const bins = [
        makeBin({ id: binId('bin-1'), linkedDesignId: designId('design-1') }),
        makeBin({ id: binId('bin-2'), linkedDesignId: designId('design-2') }),
        makeBin({ id: binId('bin-3'), linkedDesignId: designId('design-1') }),
      ];

      const result = getBinsLinkedToDesign(bins, designId('design-1'));

      expect(result).toHaveLength(2);
      expect(result.map((b) => b.id)).toEqual(['bin-1', 'bin-3']);
    });

    it('returns empty array when no bins are linked to design', () => {
      const bins = [
        makeBin({ id: binId('bin-1'), linkedDesignId: designId('design-2') }),
        makeBin({ id: binId('bin-2') }),
      ];

      const result = getBinsLinkedToDesign(bins, designId('design-1'));
      expect(result).toEqual([]);
    });

    it('returns empty array for empty bins list', () => {
      expect(getBinsLinkedToDesign([], designId('design-1'))).toEqual([]);
    });
  });

  describe('getLinkedDesignIds', () => {
    it('returns unique design IDs', () => {
      const bins = [
        makeBin({ id: binId('bin-1'), linkedDesignId: designId('design-1') }),
        makeBin({ id: binId('bin-2'), linkedDesignId: designId('design-2') }),
        makeBin({ id: binId('bin-3'), linkedDesignId: designId('design-1') }),
        makeBin({ id: binId('bin-4') }),
      ];

      const result = getLinkedDesignIds(bins);

      expect(result).toHaveLength(2);
      expect(result).toContain('design-1');
      expect(result).toContain('design-2');
    });

    it('returns empty array when no bins are linked', () => {
      const bins = [makeBin({ id: binId('bin-1') }), makeBin({ id: binId('bin-2') })];
      expect(getLinkedDesignIds(bins)).toEqual([]);
    });
  });

  describe('getLinkedBins', () => {
    it('returns all bins that have a linkedDesignId', () => {
      const bins = [
        makeBin({ id: binId('bin-1'), linkedDesignId: designId('design-1') }),
        makeBin({ id: binId('bin-2') }),
        makeBin({ id: binId('bin-3'), linkedDesignId: designId('design-2') }),
      ];

      const result = getLinkedBins(bins);

      expect(result).toHaveLength(2);
      expect(result.map((b) => b.id)).toEqual(['bin-1', 'bin-3']);
    });
  });

  describe('binMatchesDesign', () => {
    it('returns true when dimensions match', () => {
      const bin = makeBin({ width: gridUnits(2), depth: gridUnits(3), height: heightUnits(4) });
      const designDims: SyncableDimensions = { width: 2, depth: 3, height: 4 };

      expect(binMatchesDesign(bin, designDims)).toBe(true);
    });

    it('returns false when dimensions differ', () => {
      const bin = makeBin({ width: gridUnits(2), depth: gridUnits(3), height: heightUnits(4) });
      const designDims: SyncableDimensions = { width: 3, depth: 3, height: 4 };

      expect(binMatchesDesign(bin, designDims)).toBe(false);
    });
  });

  describe('resolveLinkedDesign', () => {
    it('returns design ref when found in registry', () => {
      const registry = [
        makeDesignRef({ id: designId('design-1'), name: 'Design One' }),
        makeDesignRef({ id: designId('design-2'), name: 'Design Two' }),
      ];

      const result = resolveLinkedDesign(designId('design-1'), registry);

      expect(result).not.toBeNull();
      expect(result?.name).toBe('Design One');
    });

    it('returns null when design not found', () => {
      const registry = [makeDesignRef({ id: designId('design-1') })];

      const result = resolveLinkedDesign(designId('design-999'), registry);
      expect(result).toBeNull();
    });

    it('returns null when linkedDesignId is undefined', () => {
      const registry = [makeDesignRef({ id: designId('design-1') })];

      expect(resolveLinkedDesign(undefined, registry)).toBeNull();
    });

    it('returns null for empty registry', () => {
      expect(resolveLinkedDesign(designId('design-1'), [])).toBeNull();
    });
  });

  describe('linkedDesignExists', () => {
    it('returns true when design exists in registry', () => {
      const registry = [makeDesignRef({ id: designId('design-1') })];
      expect(linkedDesignExists(designId('design-1'), registry)).toBe(true);
    });

    it('returns false when design not in registry', () => {
      const registry = [makeDesignRef({ id: designId('design-1') })];
      expect(linkedDesignExists(designId('design-999'), registry)).toBe(false);
    });

    it('returns false when linkedDesignId is undefined', () => {
      const registry = [makeDesignRef({ id: designId('design-1') })];
      expect(linkedDesignExists(undefined, registry)).toBe(false);
    });
  });
});
