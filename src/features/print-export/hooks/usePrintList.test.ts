import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { usePrintList } from '@/features/print-export/hooks/usePrintList';
import { useLayoutStore } from '@/core/store/layout';
import { useSelectionStore } from '@/core/store/selection';
import { useSettingsStore } from '@/core/store/settings';
import { createDefaultLayout, generateId } from '@/core/constants';
import {
  binId,
  categoryId,
  designId,
  gridUnits,
  heightUnits,
  layerId,
  layoutId,
  mm,
} from '@/core/types';
import type { Bin, DesignId, Layout } from '@/core/types';
import { useLabelPlateCounts } from '@/shared/hooks/useLabelPlateCounts';
import type { DesignLabelInfo, DesignPlateSet } from '@/shared/hooks/useLabelPlateCounts';
import { useLinkedDesignOverhangs } from '@/shared/hooks/useLinkedDesignOverhangs';
import { useLinkedDesignKinds } from '@/shared/hooks/useLinkedDesignKinds';
import { registerLinkedSlantResolver } from '@/shared/utils/placedSlant';
import { resetCustomBinsCache } from '@/features/bin-designer/hooks/useCustomBins';
import { upsertRegistryEntry } from '@/features/bin-designer/store/customBinRegistry';
import { layoutCommands } from '@/test/layoutCommands';
import { resetAllStores } from '@/test/testUtils';
import { useHistoryStore } from '@/core/cqrs/undo/historyStore';
// The shell composition root feeds the registry's split switches to the layout.
import '@/shell/registrations/LinkedRiseRegistration';

vi.mock('@/shared/hooks/useLabelPlateCounts', () => ({
  useLabelPlateCounts: vi.fn(() => new Map()),
}));

// The registry read is exercised in `useLinkedDesignOverhangs.test.ts`; here it
// is stubbed so the fallback wiring is what is under test.
vi.mock('@/shared/hooks/useLinkedDesignOverhangs', () => ({
  useLinkedDesignOverhangs: vi.fn(() => new Map()),
}));

vi.mock('@/shared/hooks/useLinkedDesignKinds', () => ({
  useLinkedDesignKinds: vi.fn(() => new Map()),
}));

const mockUseLabelPlateCounts = vi.mocked(useLabelPlateCounts);

const mockLabelInfo = (design: DesignId, info: DesignLabelInfo): void => {
  mockUseLabelPlateCounts.mockImplementation(
    (bins) =>
      new Map(bins.flatMap((bin) => (bin.linkedDesignId === design ? [[bin.id, info]] : [])))
  );
};
const mockUseLinkedDesignOverhangs = vi.mocked(useLinkedDesignOverhangs);
const mockUseLinkedDesignKinds = vi.mocked(useLinkedDesignKinds);

// Helper to create test bins
function createTestBin(overrides: Partial<Bin> = {}): Bin {
  return {
    id: binId(generateId()),
    x: gridUnits(0),
    y: gridUnits(0),
    width: gridUnits(1),
    depth: gridUnits(1),
    height: heightUnits(3),
    layerId: layerId('layer1'),
    category: categoryId('cat1'),
    label: '',
    notes: '',
    ...overrides,
  };
}

function createTestLayout(bins: Bin[] = []): Layout {
  const layout = createDefaultLayout();
  return {
    ...layout,
    layers: [{ id: layerId('layer1'), name: 'Layer 1', height: heightUnits(3) }],
    categories: [
      { id: categoryId('cat1'), name: 'Tools', color: '#ff0000' },
      { id: categoryId('cat2'), name: 'Parts', color: '#00ff00' },
    ],
    bins,
  };
}

describe('usePrintList', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUseLabelPlateCounts.mockImplementation(() => new Map());
    mockUseLinkedDesignOverhangs.mockImplementation(() => new Map());
    mockUseLinkedDesignKinds.mockImplementation(() => new Map());

    // Reset stores
    const layout = createTestLayout();
    useLayoutStore.setState({
      layout,
      activeLayoutId: layoutId('test-layout'),
    });
    useSelectionStore.setState({
      selectedBinIds: [],
    });
  });

  describe('basic data generation', () => {
    it('returns empty rows for layout with no bins', () => {
      const { result } = renderHook(() => usePrintList());

      expect(result.current.rows).toHaveLength(0);
      expect(result.current.totalBins).toBe(0);
      expect(result.current.totalFilament).toBe(0);
      expect(result.current.totalCost).toBe(0);
    });

    it('generates rows from bins', () => {
      const layout = createTestLayout([
        createTestBin({ width: gridUnits(1), depth: gridUnits(1), height: heightUnits(3) }),
        createTestBin({
          width: gridUnits(2),
          depth: gridUnits(2),
          height: heightUnits(3),
          x: gridUnits(2),
          y: gridUnits(0),
        }),
      ]);
      useLayoutStore.setState({ layout });

      const { result } = renderHook(() => usePrintList());

      expect(result.current.rows.length).toBeGreaterThan(0);
      expect(result.current.totalBins).toBe(2);
    });

    it('calculates total filament', () => {
      const layout = createTestLayout([
        createTestBin({ width: gridUnits(1), depth: gridUnits(1), height: heightUnits(3) }),
      ]);
      useLayoutStore.setState({ layout });

      const { result } = renderHook(() => usePrintList());

      expect(result.current.totalFilament).toBeGreaterThan(0);
    });

    it('calculates total cost based on filament', () => {
      const layout = createTestLayout([
        createTestBin({ width: gridUnits(2), depth: gridUnits(2), height: heightUnits(3) }),
      ]);
      useLayoutStore.setState({ layout });

      const { result } = renderHook(() => usePrintList());

      expect(result.current.totalCost).toBeGreaterThan(0);
    });

    it('calculates spool percentage', () => {
      const layout = createTestLayout([
        createTestBin({ width: gridUnits(2), depth: gridUnits(2), height: heightUnits(3) }),
      ]);
      useLayoutStore.setState({ layout });

      const { result } = renderHook(() => usePrintList());

      expect(result.current.spoolPercentage).toBeGreaterThan(0);
      expect(result.current.spoolPercentage).toBeLessThanOrEqual(100);
    });

    it('calculates print time', () => {
      const layout = createTestLayout([
        createTestBin({ width: gridUnits(2), depth: gridUnits(2), height: heightUnits(3) }),
      ]);
      useLayoutStore.setState({ layout });

      const { result } = renderHook(() => usePrintList());

      expect(result.current.totalPrintTimeHours).toBeGreaterThan(0);
    });
  });

  describe('filtering', () => {
    it('toggles category visibility', () => {
      const layout = createTestLayout([
        createTestBin({ category: categoryId('cat1') }),
        createTestBin({ category: categoryId('cat2'), x: gridUnits(1) }),
      ]);
      useLayoutStore.setState({ layout });

      const { result } = renderHook(() => usePrintList());

      // Initially all categories visible
      const initialRowCount = result.current.rows.length;
      expect(result.current.filters.hiddenCategoryIds.size).toBe(0);

      // Hide cat1
      act(() => {
        result.current.toggleCategoryVisibility('cat1');
      });

      expect(result.current.filters.hiddenCategoryIds.has(categoryId('cat1'))).toBe(true);
      expect(result.current.rows.length).toBeLessThan(initialRowCount);

      // Toggle again to show
      act(() => {
        result.current.toggleCategoryVisibility('cat1');
      });

      expect(result.current.filters.hiddenCategoryIds.has(categoryId('cat1'))).toBe(false);
    });

    it('resets filters', () => {
      const { result } = renderHook(() => usePrintList());

      // Set some filters
      act(() => {
        result.current.toggleCategoryVisibility('cat1');
        result.current.setSort('area');
        result.current.toggleGroupByCategory();
      });

      expect(result.current.filters.hiddenCategoryIds.size).toBe(1);
      expect(result.current.filters.sortKey).toBe('area');
      expect(result.current.filters.groupByCategory).toBe(true);

      // Reset
      act(() => {
        result.current.resetFilters();
      });

      expect(result.current.filters.hiddenCategoryIds.size).toBe(0);
      expect(result.current.filters.sortKey).toBe('default');
      expect(result.current.filters.groupByCategory).toBe(false);
    });
  });

  describe('sorting', () => {
    it('sets sort key', () => {
      const { result } = renderHook(() => usePrintList());

      act(() => {
        result.current.setSort('area');
      });

      expect(result.current.filters.sortKey).toBe('area');
    });

    it('toggles sort order when clicking same sort key', () => {
      const { result } = renderHook(() => usePrintList());

      act(() => {
        result.current.setSort('area');
      });

      expect(result.current.filters.sortOrder).toBe('desc');

      act(() => {
        result.current.setSort('area');
      });

      expect(result.current.filters.sortOrder).toBe('asc');
    });

    it('resets to desc when changing sort key', () => {
      const { result } = renderHook(() => usePrintList());

      // Set to area, toggle to asc
      act(() => {
        result.current.setSort('area');
        result.current.setSort('area');
      });

      expect(result.current.filters.sortOrder).toBe('asc');

      // Change to height
      act(() => {
        result.current.setSort('height');
      });

      expect(result.current.filters.sortOrder).toBe('desc');
    });

    it('toggles sort order independently', () => {
      const { result } = renderHook(() => usePrintList());

      expect(result.current.filters.sortOrder).toBe('desc');

      act(() => {
        result.current.toggleSortOrder();
      });

      expect(result.current.filters.sortOrder).toBe('asc');

      act(() => {
        result.current.toggleSortOrder();
      });

      expect(result.current.filters.sortOrder).toBe('desc');
    });
  });

  describe('grouping', () => {
    it('toggles group by category', () => {
      const layout = createTestLayout([
        createTestBin({ category: categoryId('cat1') }),
        createTestBin({ category: categoryId('cat2'), x: gridUnits(1) }),
      ]);
      useLayoutStore.setState({ layout });

      const { result } = renderHook(() => usePrintList());

      expect(result.current.groupedRows).toBeNull();

      act(() => {
        result.current.toggleGroupByCategory();
      });

      expect(result.current.groupedRows).not.toBeNull();
      expect(result.current.groupedRows!.length).toBeGreaterThan(0);
    });

    it('grouped rows contain category info', () => {
      const layout = createTestLayout([
        createTestBin({ category: categoryId('cat1') }),
        createTestBin({ category: categoryId('cat2'), x: gridUnits(1) }),
      ]);
      useLayoutStore.setState({ layout });

      const { result } = renderHook(() => usePrintList());

      act(() => {
        result.current.toggleGroupByCategory();
      });

      const groups = result.current.groupedRows!;
      expect(groups.some((g) => g.categoryId === 'cat1')).toBe(true);
      expect(groups.some((g) => g.categoryId === 'cat2')).toBe(true);
    });
  });

  describe('config', () => {
    it('allows setting filament cost per kg', () => {
      const { result } = renderHook(() => usePrintList());

      expect(result.current.config.filamentCostPerKg).toBe(20); // default from global print settings

      act(() => {
        result.current.setFilamentCostPerKg(25);
      });

      expect(result.current.config.filamentCostPerKg).toBe(25);
    });

    it('prices the list at the typical price of the currency until the reader types one', () => {
      const print = useSettingsStore.getState().settings.printSettings;
      useSettingsStore.setState((state) => ({
        settings: {
          ...state.settings,
          printSettings: { ...print, currency: 'JPY', filamentCostPerKg: null },
        },
      }));
      try {
        const { result } = renderHook(() => usePrintList());
        expect(result.current.config.filamentCostPerKg).toBe(3200);
      } finally {
        useSettingsStore.setState((state) => ({
          settings: { ...state.settings, printSettings: print },
        }));
      }
    });

    it('prevents negative cost', () => {
      const { result } = renderHook(() => usePrintList());

      act(() => {
        result.current.setFilamentCostPerKg(-10);
      });

      expect(result.current.config.filamentCostPerKg).toBe(0);
    });

    it('updates total cost when config changes', () => {
      const layout = createTestLayout([
        createTestBin({ width: gridUnits(2), depth: gridUnits(2), height: heightUnits(3) }),
      ]);
      useLayoutStore.setState({ layout });

      const { result } = renderHook(() => usePrintList());

      const initialCost = result.current.totalCost;

      act(() => {
        result.current.setFilamentCostPerKg(30); // Double the default
      });

      // Cost should roughly double
      expect(result.current.totalCost).toBeGreaterThan(initialCost);
    });
  });

  describe('selection', () => {
    it('selects bins by row', () => {
      const bin1 = createTestBin({ id: binId('bin1'), width: gridUnits(1), depth: gridUnits(1) });
      const bin2 = createTestBin({
        id: binId('bin2'),
        width: gridUnits(1),
        depth: gridUnits(1),
        x: gridUnits(1),
      });
      const layout = createTestLayout([bin1, bin2]);
      useLayoutStore.setState({ layout });

      const setSelectedBinsMock = vi.fn();
      useSelectionStore.setState({ setSelectedBins: setSelectedBinsMock });

      const { result } = renderHook(() => usePrintList());

      // Get a row and select it
      const row = result.current.rows[0];
      if (row) {
        act(() => {
          result.current.selectBinsByRow(row);
        });

        expect(setSelectedBinsMock).toHaveBeenCalledWith(row.binIds);
      }
    });
  });

  describe('printed mark', () => {
    beforeEach(() => {
      resetAllStores();
      const twin = { width: gridUnits(1), depth: gridUnits(1) };
      useLayoutStore.setState({
        layout: createTestLayout([
          createTestBin({ id: binId('done'), ...twin, printed: true }),
          createTestBin({ id: binId('todo'), ...twin, x: gridUnits(1) }),
          createTestBin({
            id: binId('big'),
            width: gridUnits(2),
            depth: gridUnits(2),
            x: gridUnits(2),
          }),
        ]),
      });
    });

    const printedOf = (id: string): boolean | undefined =>
      useLayoutStore.getState().layout.bins.find((b) => b.id === binId(id))?.printed;

    it('counts the printed bins of each row and the bins still to print', () => {
      const { result } = renderHook(() => usePrintList());

      const twins = result.current.rows.find((r) => r.binIds.includes(binId('done')));
      expect(twins?.printedCount).toBe(1);
      expect(result.current.totalBins).toBe(3);
      expect(result.current.binsToPrint).toBe(2);
    });

    it('marks a part-printed row printed, then unmarks it, as one undo step each', () => {
      useHistoryStore.getState().clear();
      const { result } = renderHook(() => usePrintList());
      const row = () => {
        const found = result.current.rows.find((r) => r.binIds.includes(binId('done')));
        if (!found) throw new Error('row missing');
        return found;
      };

      act(() => result.current.togglePrinted(row()));
      expect(printedOf('done')).toBe(true);
      expect(printedOf('todo')).toBe(true);
      expect(printedOf('big')).toBeUndefined();
      expect(result.current.binsToPrint).toBe(1);

      act(() => result.current.togglePrinted(row()));
      expect(printedOf('done')).toBe(false);
      expect(printedOf('todo')).toBe(false);
      expect(result.current.binsToPrint).toBe(3);
      expect(useHistoryStore.getState().past).toHaveLength(2);

      act(() => {
        useHistoryStore.getState().undo();
      });
      expect(printedOf('done')).toBe(true);
      expect(printedOf('todo')).toBe(true);
    });
  });

  describe('split detection', () => {
    it('detects bins that need splitting', () => {
      // Create a large bin that exceeds print bed
      const layout = createTestLayout([
        createTestBin({ width: gridUnits(10), depth: gridUnits(10), height: heightUnits(3) }), // Way larger than typical print bed
      ]);
      layout.printBedSize = mm(84); // Small print bed (2 grid units)
      useLayoutStore.setState({ layout });

      const { result } = renderHook(() => usePrintList());

      // Some rows should need splitting
      expect(result.current.hasAnySplits).toBe(true);
    });

    it('reports no splits for small bins', () => {
      const layout = createTestLayout([
        createTestBin({ width: gridUnits(1), depth: gridUnits(1), height: heightUnits(3) }),
      ]);
      useLayoutStore.setState({ layout });

      const { result } = renderHook(() => usePrintList());

      expect(result.current.hasAnySplits).toBe(false);
    });
  });

  describe('a linked design that turns splitting off', () => {
    const WHOLE = designId('d-whole');

    beforeEach(() => {
      localStorage.clear();
      resetCustomBinsCache();
    });

    function placeLong(splitToFitBed?: false): void {
      upsertRegistryEntry({
        id: WHOLE,
        name: 'Long',
        width: 6,
        depth: 1,
        height: 3,
        updatedAt: '2026-11-12T00:00:00.000Z',
        ...(splitToFitBed === false ? { splitToFitBed } : {}),
      });
      const bin = createTestBin({
        width: gridUnits(6),
        depth: gridUnits(1),
        linkedDesignId: WHOLE,
      });
      useLayoutStore.setState({ layout: { ...createTestLayout([bin]), printBedSize: mm(180) } });
    }

    it('lists its bin in one piece, larger than the bed', () => {
      placeLong(false);
      const { result } = renderHook(() => usePrintList());
      expect(result.current.rows[0].needsSplit).toBe(false);
      expect(result.current.rows[0].keptWhole).toBe(true);
      expect(result.current.totalPieces).toBe(1);
      expect(result.current.hasAnySplits).toBe(false);
    });

    it('splits the same bin when its design predates the switch', () => {
      placeLong();
      const { result } = renderHook(() => usePrintList());
      expect(result.current.rows[0].needsSplit).toBe(true);
      expect(result.current.rows[0].keptWhole).toBeUndefined();
      expect(result.current.totalPieces).toBe(2);
    });
  });

  describe('categories', () => {
    it('returns categories from layout', () => {
      const { result } = renderHook(() => usePrintList());

      expect(result.current.categories).toHaveLength(2);
      expect(result.current.categories[0].name).toBe('Tools');
      expect(result.current.categories[1].name).toBe('Parts');
    });
  });

  describe('aggregates', () => {
    it('calculates total bins correctly', () => {
      const layout = createTestLayout([
        createTestBin({ x: gridUnits(0), y: gridUnits(0) }),
        createTestBin({ x: gridUnits(1), y: gridUnits(0) }),
        createTestBin({ x: gridUnits(2), y: gridUnits(0) }),
      ]);
      useLayoutStore.setState({ layout });

      const { result } = renderHook(() => usePrintList());

      expect(result.current.totalBins).toBe(3);
    });

    it('calculates total pieces correctly', () => {
      // Bins of different sizes will generate different piece counts when split
      const layout = createTestLayout([
        createTestBin({ width: gridUnits(1), depth: gridUnits(1), height: heightUnits(3) }), // 1 piece
        createTestBin({
          width: gridUnits(1),
          depth: gridUnits(1),
          height: heightUnits(3),
          x: gridUnits(1),
        }), // 1 piece
      ]);
      useLayoutStore.setState({ layout });

      const { result } = renderHook(() => usePrintList());

      // Each 1x1 bin is 1 piece
      expect(result.current.totalPieces).toBeGreaterThanOrEqual(2);
    });

    it('calculates spool estimate correctly', () => {
      const layout = createTestLayout([
        createTestBin({ width: gridUnits(2), depth: gridUnits(2), height: heightUnits(6) }),
      ]);
      useLayoutStore.setState({ layout });

      const { result } = renderHook(() => usePrintList());

      // Should estimate partial spools
      expect(result.current.spoolEstimate).toBeGreaterThanOrEqual(0);
    });
  });

  describe('label plate counts', () => {
    const D1 = designId('design-1');

    it('reports zero plates when no socket-mode designs are placed', () => {
      const layout = createTestLayout([createTestBin()]);
      useLayoutStore.setState({ layout });

      const { result } = renderHook(() => usePrintList());

      expect(result.current.totalLabelPlates).toBe(0);
      expect(result.current.labelPlateWidthSummary).toBe('');
      expect(result.current.rows[0].labelPlateCount).toBeUndefined();
    });

    it('multiplies per-bin plates by bin count and aggregates widths', () => {
      mockLabelInfo(D1, {
        plateSet: { perBin: 2, widthsU: [1, 2] as const },
        tabsWithoutText: false,
        blankCaptionTakesBinLabel: false,
      });
      const layout = createTestLayout([
        createTestBin({ linkedDesignId: D1, width: gridUnits(2) }),
        createTestBin({ linkedDesignId: D1, width: gridUnits(2), x: gridUnits(2) }),
        createTestBin({ x: gridUnits(4) }),
      ]);
      useLayoutStore.setState({ layout });

      const { result } = renderHook(() => usePrintList());

      const linkedRow = result.current.rows.find((r) => r.linkedDesignId === D1);
      expect(linkedRow?.labelPlateCount).toBe(4);
      expect(result.current.totalLabelPlates).toBe(4);
      expect(result.current.labelPlateWidthSummary).toBe('2× 1U, 2× 2U');
    });

    it('adds up the plates of bins in one row that need different ones', () => {
      const [first, second] = [0, 2].map((x) =>
        createTestBin({ linkedDesignId: D1, width: gridUnits(2), x: gridUnits(x) })
      );
      const info = (widthsU: DesignPlateSet['widthsU']): DesignLabelInfo => ({
        plateSet: { perBin: widthsU.length, widthsU },
        tabsWithoutText: false,
        blankCaptionTakesBinLabel: false,
      });
      mockUseLabelPlateCounts.mockImplementation(
        () =>
          new Map([
            [first.id, info([2, 2])],
            [second.id, info([1])],
          ])
      );
      useLayoutStore.setState({ layout: createTestLayout([first, second]) });

      const { result } = renderHook(() => usePrintList());

      expect(result.current.rows.map((row) => [row.binCount, row.labelPlateCount])).toEqual([
        [2, 3],
      ]);
      expect(result.current.totalLabelPlates).toBe(3);
      expect(result.current.labelPlateWidthSummary).toBe('1× 1U, 2× 2U');
    });

    it('excludes hidden categories from plate totals', () => {
      mockLabelInfo(D1, {
        plateSet: { perBin: 1, widthsU: [1] as const },
        tabsWithoutText: false,
        blankCaptionTakesBinLabel: false,
      });
      const layout = createTestLayout([createTestBin({ linkedDesignId: D1 })]);
      useLayoutStore.setState({ layout });

      const { result } = renderHook(() => usePrintList());
      expect(result.current.totalLabelPlates).toBe(1);

      act(() => {
        result.current.toggleCategoryVisibility('cat1');
      });

      expect(result.current.totalLabelPlates).toBe(0);
    });
  });

  describe('blank label tabs', () => {
    const D1 = designId('design-1');

    function render(blankCaptionTakesBinLabel: boolean) {
      mockLabelInfo(D1, { plateSet: null, tabsWithoutText: true, blankCaptionTakesBinLabel });
      useLayoutStore.setState({
        layout: createTestLayout([
          createTestBin({ linkedDesignId: D1, label: 'Screws' }),
          createTestBin({ linkedDesignId: D1, x: gridUnits(1) }),
        ]),
      });
      const { result } = renderHook(() => usePrintList());
      return {
        labeled: result.current.rows.find((r) => r.labels.includes('Screws')),
        unlabeled: result.current.rows.find((r) => r.labels.length === 0),
      };
    }

    it('spares the bins whose layout label fills the blank caption', () => {
      const { labeled, unlabeled } = render(true);
      expect(labeled?.labelTabsWithoutText).toBeUndefined();
      expect(unlabeled?.labelTabsWithoutText).toBe(true);
    });

    it('flags every bin when the design takes no layout label', () => {
      const { labeled, unlabeled } = render(false);
      expect(labeled?.labelTabsWithoutText).toBe(true);
      expect(unlabeled?.labelTabsWithoutText).toBe(true);
    });
  });

  describe('reactivity', () => {
    it('updates when bins are added', () => {
      const layout = createTestLayout([]);
      useLayoutStore.setState({ layout });

      const { result } = renderHook(() => usePrintList());

      expect(result.current.totalBins).toBe(0);

      // Add a bin
      act(() => {
        const { layout: currentLayout } = useLayoutStore.getState();
        const { addBin } = layoutCommands;
        addBin({
          layerId: currentLayout.layers[0].id,
          x: gridUnits(0),
          y: gridUnits(0),
          width: gridUnits(2),
          depth: gridUnits(2),
          height: heightUnits(3),
          category: currentLayout.categories[0].id,
          label: '',
          notes: '',
        });
      });

      expect(result.current.totalBins).toBe(1);
    });

    it('updates when bins are removed', () => {
      const bin1 = createTestBin({ id: binId('bin1') });
      const layout = createTestLayout([bin1]);
      useLayoutStore.setState({ layout });

      const { result } = renderHook(() => usePrintList());

      expect(result.current.totalBins).toBe(1);

      // Remove the bin
      act(() => {
        layoutCommands.deleteBin(binId('bin1'));
      });

      expect(result.current.totalBins).toBe(0);
    });
  });

  // The third tier of `resolveBinOverhang`: a bin with no PLACEMENT overhang
  // inherits its linked design's, which the registry carries so a synchronous
  // selector can reach it without loading params out of IndexedDB.
  describe('linked design overhang', () => {
    const DESIGN = designId('d-wide');

    function withBed(bins: Bin[]): Layout {
      // 180mm bed, 42mm grid: 4 units fit, so a 4-unit bin fits on paper.
      return { ...createTestLayout(bins), printBedSize: mm(180) };
    }

    const linkedBin = (): Bin =>
      createTestBin({
        width: gridUnits(4),
        depth: gridUnits(1),
        linkedDesignId: DESIGN,
      });

    it('splits a bin whose design overhang overruns the bed', () => {
      mockUseLinkedDesignOverhangs.mockImplementation(
        () => new Map([[DESIGN, { left: 61.5, right: 42, front: 0, back: 0, enabled: true }]])
      );
      useLayoutStore.setState({ layout: withBed([linkedBin()]) });

      const { result } = renderHook(() => usePrintList());
      expect(result.current.rows[0].needsSplit).toBe(true);
      expect(result.current.rows[0].totalPieces).toBe(2);
    });

    it('leaves the same bin unsplit when the design carries no overhang', () => {
      useLayoutStore.setState({ layout: withBed([linkedBin()]) });

      const { result } = renderHook(() => usePrintList());
      expect(result.current.rows[0].needsSplit).toBe(false);
      expect(result.current.rows[0].totalPieces).toBe(1);
    });

    // 4 units of grid fit the 180mm bed; 21mm of left padding pushes the
    // extended part to 189mm, which does not.
    function withPaddedBed(bins: Bin[]): Layout {
      return {
        ...withBed(bins),
        baseplateParams: {
          magnetHoles: false,
          magnetDiameter: mm(6),
          magnetDepth: mm(2),
          paddingLeft: mm(21),
          paddingRight: mm(0),
          paddingFront: mm(0),
          paddingBack: mm(0),
        },
      };
    }

    // Three deep, so the 189mm part cannot lie across the bed's diagonal
    // instead: one deep, it would.
    it('charges the drawer margin against the bed for a parametric design', () => {
      useLayoutStore.setState({
        layout: withPaddedBed([{ ...linkedBin(), depth: gridUnits(3), extendToMargin: true }]),
      });

      const { result } = renderHook(() => usePrintList());
      expect(result.current.rows[0].needsSplit).toBe(true);
    });

    it('prints a margin-extended bin whole when it fits the bed diagonally', () => {
      useLayoutStore.setState({
        layout: withPaddedBed([{ ...linkedBin(), extendToMargin: true }]),
      });

      const { result } = renderHook(() => usePrintList());
      expect(result.current.rows[0].needsSplit).toBe(false);
      expect(result.current.rows[0].totalPieces).toBe(1);
    });

    it('does not charge the drawer margin for an imported mesh, which prints as stored', () => {
      mockUseLinkedDesignKinds.mockImplementation(() => new Map([[DESIGN, 'importedMesh']]));
      useLayoutStore.setState({
        layout: withPaddedBed([{ ...linkedBin(), extendToMargin: true }]),
      });

      const { result } = renderHook(() => usePrintList());
      expect(result.current.rows[0].needsSplit).toBe(false);
    });

    it('ignores a design overhang for a bin that is not linked to it', () => {
      mockUseLinkedDesignOverhangs.mockImplementation(
        () => new Map([[DESIGN, { left: 61.5, right: 42, front: 0, back: 0, enabled: true }]])
      );
      useLayoutStore.setState({
        layout: withBed([createTestBin({ width: gridUnits(4), depth: gridUnits(1) })]),
      });

      const { result } = renderHook(() => usePrintList());
      expect(result.current.rows[0].needsSplit).toBe(false);
    });
  });
  describe('slanted bins', () => {
    const SLANT = { angleDeg: 40, side: 'back' as const };
    const wide = (overrides: Partial<Bin> = {}): Bin =>
      createTestBin({ width: gridUnits(6), depth: gridUnits(1), ...overrides });
    const onBed = (bins: Bin[]): Layout => ({ ...createTestLayout(bins), printBedSize: mm(180) });
    const pieces = (bins: Bin[]): number => {
      useLayoutStore.setState({ layout: onBed(bins) });
      const { result } = renderHook(() => usePrintList());
      return result.current.rows[0].totalPieces;
    };

    afterEach(() => registerLinkedSlantResolver(null));

    it('never splits a bin with a placed slant', () => {
      expect(pieces([wide()])).toBeGreaterThan(1);
      expect(pieces([wide({ slant: SLANT })])).toBe(1);
    });

    it('never splits a bin whose linked design slants', () => {
      const DESIGN = designId('d-slanted');
      registerLinkedSlantResolver((id) => (id === DESIGN ? { config: SLANT } : undefined));
      expect(pieces([wide({ linkedDesignId: DESIGN })])).toBe(1);
    });

    it('marks a slanted bin that is larger than the bed, and not one that fits', () => {
      const marked = (bins: Bin[]): boolean => {
        useLayoutStore.setState({ layout: onBed(bins) });
        return renderHook(() => usePrintList()).result.current.rows[0].keptWhole === true;
      };
      expect(marked([wide({ slant: SLANT })])).toBe(true);
      expect(marked([wide({ width: gridUnits(4), slant: SLANT })])).toBe(false);
    });

    it('splits a slanted bin whose own overhang keeps it upright, as the export does', () => {
      const overhang = { left: 5, right: 0, front: 0, back: 0 };
      expect(pieces([wide({ slant: SLANT, overhang })])).toBeGreaterThan(1);
    });
  });
});
