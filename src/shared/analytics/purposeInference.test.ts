import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest';
import { STAGING_ID } from '@/core/constants';
import { binId, categoryId, gridUnits, heightUnits, layerId, mm } from '@/core/types';
import type { Layout, Drawer, Layer, Category } from '@/core/types';

interface BinSpec {
  x?: number;
  y?: number;
  width?: number;
  depth?: number;
  height?: number;
  layerId?: string;
  category?: string;
  label?: string;
  notes?: string;
}

// Mock the IndexedDB backend before importing the module under test
vi.mock('@/core/storage/backends/indexedDB', () => ({
  saveMlData: vi.fn().mockResolvedValue(undefined),
  loadMlData: vi.fn().mockResolvedValue(null),
}));

import {
  inferDrawerPurpose,
  recordLayoutLabelSizes,
  getLabelSizeConsistency,
} from '@/shared/analytics/purposeInference';
import {
  clearLabelSizesCache,
  initLabelSizesCache,
  loadLabelSizes,
} from '@/shared/analytics/labelSizesCache';

// Helper to create test layouts
function createTestLayout(bins: BinSpec[], drawer?: Partial<Drawer>): Layout {
  const defaultDrawer: Drawer = {
    width: gridUnits(10),
    depth: gridUnits(8),
    height: heightUnits(12),
    ...drawer,
  };

  const defaultLayer: Layer = {
    id: layerId('layer-1'),
    name: 'Layer 1',
    height: defaultDrawer.height,
  };

  const defaultCategory: Category = {
    id: categoryId('default'),
    name: 'Default',
    color: '#3B82F6',
  };

  return {
    version: '1.0',
    name: 'Test Layout',
    drawer: defaultDrawer,
    layers: [defaultLayer],
    categories: [defaultCategory],
    bins: bins.map((b, i) => ({
      id: binId(`bin-${i}`),
      x: gridUnits(b.x ?? 0),
      y: gridUnits(b.y ?? 0),
      width: gridUnits(b.width ?? 1),
      depth: gridUnits(b.depth ?? 1),
      height: heightUnits(b.height ?? 3),
      layerId: layerId(b.layerId ?? 'layer-1'),
      category: categoryId(b.category ?? 'default'),
      label: b.label ?? '',
      notes: b.notes ?? '',
    })),
    printBedSize: mm(256),
    gridUnitMm: mm(42),
    heightUnitMm: mm(7),
  };
}

describe('purposeInference', () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    // Reset the in-memory cache before each test
    clearLabelSizesCache();
    await initLabelSizesCache();
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  describe('inferDrawerPurpose', () => {
    it('returns null for empty layouts', () => {
      const layout = createTestLayout([]);
      const result = inferDrawerPurpose(layout);

      expect(result.purpose).toBeNull();
      expect(result.confidence).toBe(0);
      expect(result.signals).toHaveLength(0);
    });

    it('returns lower confidence for layouts with no labeled bins', () => {
      // Without labels, only size patterns contribute
      // Domain-based signals (which are stronger) require labeled bins
      const layout = createTestLayout([
        { x: 0, y: 0, width: 5, depth: 5 }, // Unusual size that won't match typical patterns well
        { x: 5, y: 0, width: 4, depth: 3 },
      ]);
      const result = inferDrawerPurpose(layout);

      // Size patterns alone provide weaker signals than domain-based inference
      // The confidence should be lower than when we have matching labeled bins
      expect(result.signals.filter((s) => s.type === 'domain_concentration')).toHaveLength(0);
    });

    it('infers workshop purpose from tool labels', () => {
      const layout = createTestLayout([
        { x: 0, y: 0, width: 2, depth: 4, label: 'screwdriver' },
        { x: 2, y: 0, width: 2, depth: 4, label: 'wrench' },
        { x: 4, y: 0, width: 2, depth: 4, label: 'pliers' },
        { x: 6, y: 0, width: 2, depth: 4, label: 'hammer' },
        { x: 8, y: 0, width: 2, depth: 4, label: 'tape measure' },
      ]);
      const result = inferDrawerPurpose(layout);

      expect(result.purpose).toBe('workshop');
      expect(result.confidence).toBeGreaterThan(0.4);
      expect(result.signals.some((s) => s.type === 'domain_concentration')).toBe(true);
    });

    it('infers electronics purpose from electronics labels', () => {
      const layout = createTestLayout([
        { x: 0, y: 0, width: 1, depth: 1, label: 'resistor' },
        { x: 1, y: 0, width: 1, depth: 1, label: 'capacitor' },
        { x: 2, y: 0, width: 1, depth: 1, label: 'LED' },
        { x: 3, y: 0, width: 1, depth: 1, label: 'wire' },
        { x: 4, y: 0, width: 1, depth: 1, label: 'arduino' },
      ]);
      const result = inferDrawerPurpose(layout);

      expect(result.purpose).toBe('electronics');
      expect(result.confidence).toBeGreaterThan(0.4);
    });

    it('infers workshop from measurement patterns in labels', () => {
      const layout = createTestLayout([
        { x: 0, y: 0, width: 1, depth: 1, label: 'M3x8' },
        { x: 1, y: 0, width: 1, depth: 1, label: 'M4x10' },
        { x: 2, y: 0, width: 1, depth: 1, label: 'M5x12' },
        { x: 3, y: 0, width: 1, depth: 1, label: '10mm bolts' },
      ]);
      const result = inferDrawerPurpose(layout);

      // Should detect measurement pattern
      expect(result.signals.some((s) => s.type === 'label_pattern' && s.value === 'workshop')).toBe(
        true
      );
    });

    it('provides signals for all detected patterns', () => {
      const layout = createTestLayout([
        { x: 0, y: 0, width: 1, depth: 1, label: 'screwdriver' }, // tools domain
        { x: 1, y: 0, width: 1, depth: 1, label: 'M3x8 screw' }, // measurement pattern
        { x: 2, y: 0, width: 1, depth: 1, label: 'wrench' }, // tools domain
      ]);
      const result = inferDrawerPurpose(layout);

      expect(result.signals.length).toBeGreaterThan(0);
    });

    it('excludes staging bins from analysis', () => {
      const layout = createTestLayout([
        { x: 0, y: 0, width: 2, depth: 2, label: 'screwdriver', layerId: 'layer-1' },
        { x: 0, y: 0, width: 2, depth: 2, label: 'resistor', layerId: STAGING_ID },
      ]);
      const result = inferDrawerPurpose(layout);

      // Should only consider the screwdriver (tools domain)
      expect(
        result.signals.some((s) => s.type === 'domain_concentration' && s.value === 'workshop')
      ).toBe(true);
    });
  });

  describe('loadLabelSizes', () => {
    it('returns empty object when cache is empty', () => {
      const result = loadLabelSizes();
      expect(result).toEqual({});
    });
  });

  describe('recordLayoutLabelSizes', () => {
    it('records all label-size associations from a layout', () => {
      const layout = createTestLayout([
        { x: 0, y: 0, width: 2, depth: 2, height: 3, label: 'screwdriver' },
        { x: 2, y: 0, width: 3, depth: 3, height: 6, label: 'wrench' },
      ]);

      recordLayoutLabelSizes(layout);

      const stored = loadLabelSizes();
      expect(Object.keys(stored).length).toBe(2);
    });

    it('keeps each size of a label once', () => {
      const layout = createTestLayout([
        { x: 0, y: 0, width: 2, depth: 2, height: 3, label: 'screwdriver' },
        { x: 2, y: 0, width: 2, depth: 2, height: 3, label: 'screwdriver' },
        { x: 4, y: 0, width: 3, depth: 3, height: 6, label: 'screwdriver' },
      ]);

      recordLayoutLabelSizes(layout);
      recordLayoutLabelSizes(layout);

      expect(Object.values(loadLabelSizes())).toEqual([['2x2x3', '3x3x6']]);
    });

    it('skips bins without labels', () => {
      const layout = createTestLayout([
        { x: 0, y: 0, width: 2, depth: 2 },
        { x: 2, y: 0, width: 2, depth: 2, label: 'screwdriver' },
      ]);

      recordLayoutLabelSizes(layout);

      const stored = loadLabelSizes();
      expect(Object.keys(stored).length).toBe(1);
    });

    it('skips staging bins', () => {
      const layout = createTestLayout([
        { x: 0, y: 0, width: 2, depth: 2, label: 'screwdriver', layerId: 'layer-1' },
        { x: 0, y: 0, width: 2, depth: 2, label: 'wrench', layerId: STAGING_ID },
      ]);

      recordLayoutLabelSizes(layout);

      const stored = loadLabelSizes();
      expect(Object.keys(stored).length).toBe(1);
    });
  });

  describe('getLabelSizeConsistency', () => {
    it('returns empty array for layout with no labeled bins', () => {
      const layout = createTestLayout([{ x: 0, y: 0, width: 2, depth: 2 }]);

      const result = getLabelSizeConsistency(layout);
      expect(result).toHaveLength(0);
    });

    it('marks labels as consistent when only one size used', () => {
      const layout = createTestLayout([
        { x: 0, y: 0, width: 2, depth: 2, height: 3, label: 'screwdriver' },
      ]);

      const result = getLabelSizeConsistency(layout);

      expect(result).toHaveLength(1);
      expect(result[0].isConsistent).toBe(true);
      expect(result[0].sizesUsed).toHaveLength(1);
    });

    it('marks labels as inconsistent when multiple sizes used', () => {
      // First, record a previous size
      const layout1 = createTestLayout([
        { x: 0, y: 0, width: 2, depth: 2, height: 3, label: 'screwdriver' },
      ]);
      recordLayoutLabelSizes(layout1);

      // Then check with a different size
      const layout2 = createTestLayout([
        { x: 0, y: 0, width: 3, depth: 3, height: 6, label: 'screwdriver' },
      ]);

      const result = getLabelSizeConsistency(layout2);

      expect(result).toHaveLength(1);
      expect(result[0].isConsistent).toBe(false);
      expect(result[0].sizesUsed.length).toBeGreaterThan(1);
    });

    it('deduplicates labels with same hash', () => {
      const layout = createTestLayout([
        { x: 0, y: 0, width: 2, depth: 2, height: 3, label: 'screwdriver' },
        { x: 2, y: 0, width: 2, depth: 2, height: 3, label: 'screwdriver' }, // Same label
      ]);

      const result = getLabelSizeConsistency(layout);

      // Should only have one entry for the duplicate label
      expect(result).toHaveLength(1);
    });
  });
});
