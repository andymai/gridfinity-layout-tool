import type * as Storage from '@/core/storage';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, render, screen, fireEvent, within } from '@testing-library/react';
import { RightPanel } from '@/shell/RightPanel';
import { use3DPreviewKeyboard } from '@/shared/hooks/use3DPreviewKeyboard';
import { useLayoutStore, useToastStore, useViewStore, useSettingsStore } from '@/core/store';
import type { EnhancedPrintRow } from '@/core/types';
import { binId, categoryId, designId, gridUnits, heightUnits, mm } from '@/core/types';
import { resetAllStores, createTestBin, createTestLayout } from '@/test/testUtils';
import { STAGING_ID } from '@/core/constants';
import { liveTextInDisabledTone } from '@/test/textTone';
import { trackEvent } from '@/shared/analytics/posthog';
import type { UseBinInspectorReturn } from '@/features/bin-inspector';
import type * as PrintListParts from '@/features/print-export/components';
import type { UsePrintListReturn } from '@/features/print-export/hooks/usePrintList';

// Mock inspector components
vi.mock('@/features/bin-inspector', () => ({
  useBinInspector: vi.fn(),
  SingleBinInspector: ({ onClose }: { onClose: () => void }) => (
    <div data-testid="single-bin-inspector">
      <button onClick={onClose}>Close Single</button>
    </div>
  ),
  MultiBinInspector: ({ onClose }: { onClose: () => void }) => (
    <div data-testid="multi-bin-inspector">
      <button onClick={onClose}>Close Multi</button>
    </div>
  ),
  EmptyState: ({ compact }: { compact?: boolean }) => (
    <div data-testid="empty-state" data-compact={String(Boolean(compact))}>
      No selection
    </div>
  ),
}));

vi.mock('@/shell/Print/SplitPreview', () => ({
  SplitPreview: ({
    width,
    depth,
    pieces,
  }: {
    width: number;
    depth: number;
    pieces: { width: number; depth: number; count: number }[];
  }) => (
    <div data-testid="split-preview">
      Split: {width}×{depth} into {pieces.length} pieces
    </div>
  ),
}));

// Mock Print components from print-export feature
vi.mock('@/features/print-export/components', async (orig) => ({
  ...(await orig<typeof PrintListParts>()),
  PrintListSummary: ({ totalBins, totalPieces }: { totalBins: number; totalPieces: number }) => (
    <div data-testid="print-list-summary">
      Summary: {totalBins} bins, {totalPieces} pieces
    </div>
  ),
  PrintListEmpty: () => <div data-testid="print-list-empty">No bins to print</div>,
  PrintedMark: ({ printed, total }: { printed: number; total: number }) => (
    <span data-testid="printed-mark">
      {printed}/{total}
    </span>
  ),
}));

vi.mock('@/shared/components/ConfirmDialog', () => ({
  ConfirmDialog: ({
    isOpen,
    title,
    message,
    onConfirm,
    onCancel,
  }: {
    isOpen: boolean;
    title: string;
    message: string;
    onConfirm: () => void;
    onCancel: () => void;
  }) =>
    isOpen ? (
      <div data-testid="confirm-dialog">
        <div data-testid="confirm-title">{title}</div>
        <div data-testid="confirm-message">{message}</div>
        <button onClick={onConfirm}>Confirm Delete</button>
        <button onClick={onCancel}>Cancel Delete</button>
      </div>
    ) : null,
}));

// Mock storage utilities
const mockExportPrintListTSV = vi.fn<typeof Storage.exportPrintListTSV>(
  () => 'Size\tHeight\tQty\n2×2\t3\t1'
);
vi.mock('@/core/storage', async (orig) => ({
  ...(await orig<typeof Storage>()),
  exportPrintListTSV: (...args: Parameters<typeof Storage.exportPrintListTSV>) =>
    mockExportPrintListTSV(...args),
}));

vi.mock('@/shared/analytics/posthog', () => ({
  trackEvent: vi.fn(),
  trackLayoutSnapshot: vi.fn(),
}));

// Mock clipboard
const mockWriteText = vi.fn().mockResolvedValue(undefined);
Object.defineProperty(navigator, 'clipboard', {
  value: { writeText: mockWriteText },
  writable: true,
});

// Mock usePrintList hook
const mockSelectBinsByRow = vi.fn();
let mockPrintListReturn: UsePrintListReturn;

vi.mock('@/features/print-export/hooks/usePrintList', () => ({
  usePrintList: () => mockPrintListReturn,
}));

import { useBinInspector } from '@/features/bin-inspector';
const mockUseBinInspector = useBinInspector as ReturnType<typeof vi.fn>;

describe('RightPanel', () => {
  const mockLayout = createTestLayout({
    categories: [
      { id: categoryId('coral'), name: 'Coral', color: '#FF6B6B' },
      { id: categoryId('blue'), name: 'Blue', color: '#4ECDC4' },
    ],
    bins: [
      createTestBin({
        id: binId('bin1'),
        width: gridUnits(2),
        depth: gridUnits(2),
        category: categoryId('coral'),
        label: 'Screws',
        notes: 'M3',
      }),
    ],
  });

  const createMockInspector = (
    overrides: Partial<UseBinInspectorReturn> = {}
  ): UseBinInspectorReturn => ({
    selectedBins: [],
    isMultiSelect: false,
    bin: null,
    category: null,
    layer: null,
    constraints: {
      minHeight: 2,
      maxHeight: 12,
      maxClearance: 9,
      maxGridUnits: { width: 6, depth: 6 },
      overhangMm: { width: 0, depth: 0 },
      needsSplit: false,
      heightRange: '2u – 12u',
      maxHeightReason: 'drawer_height',
    },
    updateField: vi.fn(),
    updateCustomProperties: vi.fn(),
    updateItems: vi.fn(),
    updateMultiCustomProperty: vi.fn(),
    updateMultiCategory: vi.fn(),
    updateMultiHeight: vi.fn(),
    setMultiHeightTo: vi.fn(),
    updateMultiClearance: vi.fn(),
    moveToLayer: vi.fn(),
    updateMultiLayer: vi.fn(),
    requestDelete: vi.fn(),
    confirmDelete: vi.fn(),
    cancelDelete: vi.fn(),
    moveToStaging: vi.fn(),
    clearSelection: vi.fn(),
    rotateBin: vi.fn(),
    applySuggestedSize: vi.fn(),
    canApplySuggestedSize: vi.fn(),
    toggleLock: vi.fn(),
    setMultiLock: vi.fn(),
    togglePrinted: vi.fn(),
    setMultiPrinted: vi.fn(),
    deleteConfirmState: null,
    layout: mockLayout,
    categories: mockLayout.categories,
    existingPropertyKeys: [],
    ...overrides,
  });

  const createMockPrintList = (
    overrides: Partial<UsePrintListReturn> = {}
  ): UsePrintListReturn => ({
    rows: [],
    groupedRows: null,
    totalBins: 0,
    binsToPrint: 0,
    totalPieces: 0,
    totalFilament: 0,
    totalCost: 0,
    totalPrintTimeHours: 0,
    spoolEstimate: 0,
    spoolPercentage: 0,
    hasAnySplits: false,
    totalLabelPlates: 0,
    labelPlateWidthSummary: '',
    filters: {
      hiddenCategoryIds: new Set(),
      sortKey: 'default',
      sortOrder: 'desc',
      groupByCategory: false,
    },
    setSort: vi.fn(),
    toggleSortOrder: vi.fn(),
    toggleCategoryVisibility: vi.fn(),
    toggleGroupByCategory: vi.fn(),
    resetFilters: vi.fn(),
    config: {
      filamentCostPerKg: 25,
      metersPerKg: 330,
    },
    setFilamentCostPerKg: vi.fn(),
    selectBinsByRow: mockSelectBinsByRow,
    togglePrinted: vi.fn(),
    categories: mockLayout.categories,
    ...overrides,
  });

  beforeEach(() => {
    resetAllStores();
    vi.clearAllMocks();

    useLayoutStore.setState({ layout: mockLayout });
    useViewStore.setState({ rightPanelCollapsed: false });

    mockUseBinInspector.mockReturnValue(createMockInspector());
    mockPrintListReturn = createMockPrintList();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('collapsed state', () => {
    it('renders collapsed panel with expand button', () => {
      useViewStore.setState({ rightPanelCollapsed: true });
      render(<RightPanel />);

      const expandButton = screen.getByRole('button', { name: 'Expand right panel' });
      expect(expandButton).toBeInTheDocument();
    });

    it('expands panel when expand button clicked', () => {
      useViewStore.setState({ rightPanelCollapsed: true });
      render(<RightPanel />);

      fireEvent.click(screen.getByRole('button', { name: 'Expand right panel' }));

      expect(useViewStore.getState().rightPanelCollapsed).toBe(false);
    });

    it('has narrow width when collapsed', () => {
      useViewStore.setState({ rightPanelCollapsed: true });
      const { container } = render(<RightPanel />);

      const aside = container.querySelector('aside');
      expect(aside).toHaveStyle({ width: '48px' });
    });
  });

  describe('beside the Ask AI dock', () => {
    it('gives the dock its place, brings Inspector and History back, and keeps the reader choice', () => {
      useViewStore.getState().setRightPanelYielded(true);
      const { container } = render(<RightPanel />);
      expect(container.querySelector('aside')).toHaveStyle({ width: '48px' });
      fireEvent.click(screen.getByRole('button', { name: 'Show Inspector and History' }));
      expect(useViewStore.getState().rightPanelPeek).toBe(true);
      expect(container.querySelector('aside')).toHaveStyle({ width: '288px' });
      fireEvent.click(screen.getByRole('button', { name: 'Collapse right panel' }));
      expect(container.querySelector('aside')).toHaveStyle({ width: '48px' });
      expect(useViewStore.getState().rightPanelCollapsed).toBe(false);
      act(() => useViewStore.getState().setRightPanelYielded(false));
      expect(container.querySelector('aside')).toHaveStyle({ width: '288px' });
    });

    it('lets a toggle from elsewhere, such as Edit in a bin menu, act on the dock and not the setting', () => {
      useViewStore.getState().setRightPanelYielded(true);
      const { container } = render(<RightPanel />);
      act(() => useViewStore.getState().toggleRightPanel());
      expect(container.querySelector('aside')).toHaveStyle({ width: '288px' });
      expect(useViewStore.getState().rightPanelCollapsed).toBe(false);
    });
  });

  describe('tabs', () => {
    const selectedTab = (): string | null =>
      screen.getByRole('tab', { selected: true }).textContent;

    it('goes from the history to the inspector when an action outside shows it', () => {
      render(<RightPanel />);
      fireEvent.click(screen.getByRole('tab', { name: 'History' }));
      expect(selectedTab()).toBe('History');
      act(() => useViewStore.getState().showInspector());
      expect(selectedTab()).toBe('Inspector');
      expect(screen.getByTestId('empty-state')).toBeInTheDocument();
    });

    it('keeps the history tab while the panel is hidden, and starts on the inspector after it goes', () => {
      const { unmount } = render(<RightPanel />);
      fireEvent.click(screen.getByRole('tab', { name: 'History' }));
      act(() => useViewStore.getState().toggleRightPanel());
      act(() => useViewStore.getState().toggleRightPanel());
      expect(selectedTab()).toBe('History');
      unmount();
      render(<RightPanel />);
      expect(selectedTab()).toBe('Inspector');
    });
  });

  describe('expanded state', () => {
    it('renders expanded panel with collapse button', () => {
      render(<RightPanel />);

      const collapseButton = screen.getByRole('button', { name: 'Collapse right panel' });
      expect(collapseButton).toBeInTheDocument();
    });

    it('collapses panel when collapse button clicked', () => {
      render(<RightPanel />);

      fireEvent.click(screen.getByRole('button', { name: 'Collapse right panel' }));

      expect(useViewStore.getState().rightPanelCollapsed).toBe(true);
    });

    it('has full width when expanded', () => {
      const { container } = render(<RightPanel />);

      const aside = container.querySelector('aside');
      expect(aside).toHaveStyle({ width: '288px' });
    });

    it('displays Inspector header', () => {
      render(<RightPanel />);

      expect(screen.getByText('Inspector')).toBeInTheDocument();
    });
  });

  describe('inspector section', () => {
    it('shows EmptyState when no selection', () => {
      mockUseBinInspector.mockReturnValue(
        createMockInspector({
          bin: null,
          isMultiSelect: false,
        })
      );

      render(<RightPanel />);

      expect(screen.getByTestId('empty-state')).toBeInTheDocument();
      expect(screen.getByRole('region', { name: 'Selection' })).toBeInTheDocument();
    });

    it('keeps the full empty state until the grid holds a bin, and a stashed bin does not count', () => {
      const layout = createTestLayout();
      const withBins = (bins: ReturnType<typeof createTestBin>[]): UseBinInspectorReturn =>
        createMockInspector({ bin: null, isMultiSelect: false, layout: { ...layout, bins } });

      mockUseBinInspector.mockReturnValue(
        withBins([createTestBin({ id: binId('stashed'), layerId: STAGING_ID })])
      );
      const { rerender } = render(<RightPanel />);
      expect(screen.getByTestId('empty-state')).toHaveAttribute('data-compact', 'false');

      mockUseBinInspector.mockReturnValue(
        withBins([createTestBin({ id: binId('placed'), layerId: layout.layers[0].id })])
      );
      rerender(<RightPanel />);
      expect(screen.getByTestId('empty-state')).toHaveAttribute('data-compact', 'true');
    });

    it('shows SingleBinInspector when one bin selected', () => {
      const bin = mockLayout.bins[0];
      mockUseBinInspector.mockReturnValue(
        createMockInspector({
          bin,
          selectedBins: [bin],
          isMultiSelect: false,
        })
      );

      render(<RightPanel />);

      expect(screen.getByTestId('single-bin-inspector')).toBeInTheDocument();
      expect(screen.getByRole('region', { name: 'Bin properties' })).toBeInTheDocument();
    });

    it('shows MultiBinInspector when multiple bins selected', () => {
      const bins = [mockLayout.bins[0], { ...mockLayout.bins[0], id: binId('bin2') }];
      mockUseBinInspector.mockReturnValue(
        createMockInspector({
          selectedBins: bins,
          isMultiSelect: true,
        })
      );

      render(<RightPanel />);

      expect(screen.getByTestId('multi-bin-inspector')).toBeInTheDocument();
      expect(screen.getByRole('region', { name: 'Multi-selection' })).toBeInTheDocument();
    });

    it('calls clearSelection when single inspector close clicked', () => {
      const bin = mockLayout.bins[0];
      const mockClearSelection = vi.fn();
      mockUseBinInspector.mockReturnValue(
        createMockInspector({
          bin,
          selectedBins: [bin],
          isMultiSelect: false,
          clearSelection: mockClearSelection,
        })
      );

      render(<RightPanel />);

      fireEvent.click(screen.getByText('Close Single'));

      expect(mockClearSelection).toHaveBeenCalled();
    });

    it('calls clearSelection when multi inspector close clicked', () => {
      const bins = [mockLayout.bins[0], { ...mockLayout.bins[0], id: binId('bin2') }];
      const mockClearSelection = vi.fn();
      mockUseBinInspector.mockReturnValue(
        createMockInspector({
          selectedBins: bins,
          isMultiSelect: true,
          clearSelection: mockClearSelection,
        })
      );

      render(<RightPanel />);

      fireEvent.click(screen.getByText('Close Multi'));

      expect(mockClearSelection).toHaveBeenCalled();
    });
  });

  describe('print list section - empty', () => {
    it('shows PrintListEmpty when no rows', () => {
      render(<RightPanel />);

      expect(screen.getByTestId('print-list-empty')).toBeInTheDocument();
    });

    it('hides bin count badge when empty', () => {
      render(<RightPanel />);

      expect(screen.queryByText('0')).not.toBeInTheDocument();
    });

    it('hides copy button when empty', () => {
      render(<RightPanel />);

      expect(screen.queryByLabelText('Copy the list for a spreadsheet')).not.toBeInTheDocument();
    });
  });

  describe('print list section - with data', () => {
    const printRow: EnhancedPrintRow = {
      size: '2×2',
      height: heightUnits(3),
      binCount: 2,
      binIds: [binId('bin1'), binId('bin2')],
      labels: ['Screws'],
      notes: 'M3',
      needsSplit: false,
      pieces: [],
      totalPieces: 2,
      filament: 1.5,
      categoryIds: [categoryId('coral')],
      area: 4,
      costEstimate: 0.11,
      spoolPercentage: 0.5,
    };

    beforeEach(() => {
      mockPrintListReturn = createMockPrintList({
        rows: [printRow],
        totalBins: 2,
        totalPieces: 2,
        totalFilament: 1.5,
      });
    });

    it('displays bin count badge', () => {
      render(<RightPanel />);

      const badge = within(screen.getByRole('button', { name: /^Bin list/ })).getByText('2');
      expect(badge).toBeInTheDocument();
    });

    it('keeps the extra category count and the label plate count off the disabled tone', () => {
      mockPrintListReturn = createMockPrintList({
        rows: [
          {
            ...printRow,
            categoryIds: ['a', 'b', 'c', 'd'].map((id) => categoryId(id)),
            labelPlateCount: 2,
          },
        ],
        totalBins: 2,
        totalPieces: 2,
        totalFilament: 1.5,
      });
      const { container } = render(<RightPanel />);

      expect(screen.getByText('+1')).toBeInTheDocument();
      expect(liveTextInDisabledTone(container)).toEqual([]);
    });

    it('displays print list table', () => {
      render(<RightPanel />);

      expect(screen.getByText('Size')).toBeInTheDocument();
      expect(screen.getByText('H')).toBeInTheDocument();
      expect(screen.getByText('Qty')).toBeInTheDocument();
    });

    it('displays row data', () => {
      render(<RightPanel />);

      expect(screen.getByText('2×2')).toBeInTheDocument();
      expect(screen.getByText('3u')).toBeInTheDocument();
    });

    it('shows how many bins of each row are printed', () => {
      mockPrintListReturn = createMockPrintList({
        rows: [{ ...printRow, printedCount: 1 }],
        totalBins: printRow.binCount,
      });
      render(<RightPanel />);

      expect(screen.getByTestId('printed-mark')).toHaveTextContent(`1/${printRow.binCount}`);
    });

    it('displays label if present', () => {
      render(<RightPanel />);

      expect(screen.getByText('Screws')).toBeInTheDocument();
    });

    it('displays notes icon if notes present', () => {
      render(<RightPanel />);

      // Notes icon has title attribute
      expect(screen.getByTitle('M3')).toBeInTheDocument();
    });

    it('counts custom properties with the plural form that fits the count', () => {
      mockPrintListReturn = createMockPrintList({
        rows: [
          { ...printRow, customProperties: { SKU: 'A1' } },
          { ...printRow, size: '1×1', customProperties: { SKU: 'B2', Qty: '4' } },
        ],
        totalBins: 4,
        totalPieces: 4,
        totalFilament: 3,
      });

      render(<RightPanel />);

      expect(screen.getByTitle('1 custom property')).toBeInTheDocument();
      expect(screen.getByTitle('2 custom properties')).toBeInTheDocument();
    });

    it('marks a row whose design prints it in one piece past the bed', () => {
      mockPrintListReturn = createMockPrintList({
        rows: [{ ...printRow, size: '8×1', keptWhole: true }],
        totalBins: 2,
        totalPieces: 2,
        totalFilament: 1.5,
      });

      render(<RightPanel />);

      expect(screen.getByText('Exceeds print size, prints in one piece')).toBeInTheDocument();
      expect(screen.queryByLabelText('Click to see split preview')).not.toBeInTheDocument();
    });

    it('shows PrintListSummary', () => {
      render(<RightPanel />);

      expect(screen.getByTestId('print-list-summary')).toBeInTheDocument();
    });

    it('renders the nozzle size input when rows exist', () => {
      render(<RightPanel />);

      expect(screen.getByLabelText('Nozzle size')).toBeInTheDocument();
    });

    it('updates the shared nozzle setting when the input changes', () => {
      render(<RightPanel />);

      const input = screen.getByLabelText('Nozzle size');
      // DeferredNumberInput commits on blur; change to a value distinct from the
      // 0.4mm default so the commit isn't skipped as a no-op.
      fireEvent.change(input, { target: { value: '0.6' } });
      fireEvent.blur(input);

      expect(useSettingsStore.getState().settings.printSettings.nozzleSizeMm).toBe(0.6);
    });

    it('selects bins when row clicked', () => {
      render(<RightPanel />);

      fireEvent.click(screen.getByText('2×2'));

      expect(mockSelectBinsByRow).toHaveBeenCalledWith(printRow);
    });

    it('selects bins from the keyboard, with Enter and with Space', () => {
      render(<RightPanel />);
      const row = screen.getByText('2×2').closest('tr');
      if (!row) throw new Error('row not found');

      expect(row).toHaveAttribute('tabindex', '0');
      fireEvent.keyDown(row, { key: 'Enter' });
      fireEvent.keyDown(row, { key: ' ' });

      expect(mockSelectBinsByRow).toHaveBeenCalledTimes(2);
    });

    it('keeps Space on a row from also expanding the 3D preview', () => {
      const togglePreviewExpanded = vi.fn();
      function PreviewKeys() {
        use3DPreviewKeyboard({
          isPreviewVisible: true,
          isPreviewExpanded: false,
          togglePreviewVisibility: vi.fn(),
          togglePreviewExpanded,
          setPreviewExpanded: vi.fn(),
          toggleExplodedView: vi.fn(),
          isExplodedSupported: false,
        });
        return null;
      }
      render(
        <>
          <PreviewKeys />
          <RightPanel />
        </>
      );
      const row = screen.getByText('2×2').closest('tr');
      if (!row) throw new Error('row not found');

      fireEvent.keyDown(row, { key: ' ' });

      expect(mockSelectBinsByRow).toHaveBeenCalledTimes(1);
      expect(togglePreviewExpanded).not.toHaveBeenCalled();
    });

    it('names the unit of the filament column in its header', () => {
      render(<RightPanel />);

      expect(screen.getByRole('columnheader', { name: 'Fil. (m)' })).toBeInTheDocument();
    });
  });

  describe('print list - copy functionality', () => {
    beforeEach(() => {
      mockPrintListReturn = createMockPrintList({
        rows: [
          {
            size: '2×2',
            height: heightUnits(3),
            binCount: 1,
            binIds: [binId('bin1')],
            labels: [],
            notes: '',
            needsSplit: false,
            pieces: [],
            totalPieces: 1,
            filament: 0.8,
            categoryIds: [categoryId('coral')],
            area: 4,
            costEstimate: 0.06,
            spoolPercentage: 0.2,
          },
        ],
        totalBins: 1,
      });
    });

    it('shows copy button when rows exist', () => {
      render(<RightPanel />);

      expect(screen.getByLabelText('Copy the list for a spreadsheet')).toBeInTheDocument();
    });

    it('copies TSV to clipboard when copy clicked', async () => {
      render(<RightPanel />);

      fireEvent.click(screen.getByLabelText('Copy the list for a spreadsheet'));

      expect(mockExportPrintListTSV).toHaveBeenCalled();
      expect(mockWriteText).toHaveBeenCalledWith('Size\tHeight\tQty\n2×2\t3\t1');
    });

    it.each([
      { grid: 'a square grid', gridUnitMmY: undefined, depthPitch: 42 },
      { grid: 'a grid that is not square', gridUnitMmY: mm(21), depthPitch: 21 },
    ])('copies with the depth pitch of $grid', ({ gridUnitMmY, depthPitch }) => {
      const layout = { ...mockLayout, gridUnitMmY };
      mockUseBinInspector.mockReturnValue(createMockInspector({ layout }));
      render(<RightPanel />);

      fireEvent.click(screen.getByLabelText('Copy the list for a spreadsheet'));

      expect(mockExportPrintListTSV).toHaveBeenCalledWith(mockPrintListReturn.rows, {
        gridUnitMm: 42,
        gridUnitMmY: depthPitch,
        categories: mockLayout.categories,
      });
    });

    it('shows checkmark feedback after copy', async () => {
      vi.useFakeTimers();
      render(<RightPanel />);

      await act(async () => {
        fireEvent.click(screen.getByLabelText('Copy the list for a spreadsheet'));
      });

      // The checkmark SVG has text-success class
      const copyButton = screen.getByLabelText('Copy the list for a spreadsheet');
      const svg = copyButton.querySelector('svg');
      expect(svg).toHaveClass('text-success');

      vi.useRealTimers();
    });

    it('shows no checkmark and says so when the clipboard refuses the list', async () => {
      mockWriteText.mockRejectedValueOnce(new DOMException('denied', 'NotAllowedError'));
      render(<RightPanel />);
      const copyButton = screen.getByLabelText('Copy the list for a spreadsheet');

      await act(async () => {
        fireEvent.click(copyButton);
      });

      expect(copyButton.querySelector('svg')).not.toHaveClass('text-success');
      expect(useToastStore.getState().toasts.map((toast) => toast.message)).toEqual([
        "Couldn't copy the list.",
      ]);
      expect(trackEvent).not.toHaveBeenCalledWith('ui.layoutExported', { format: 'tsv' });
    });
  });

  describe('print list - layout export shortcut', () => {
    const linkedLayout = createTestLayout({
      categories: mockLayout.categories,
      bins: [createTestBin({ id: binId('bin1'), linkedDesignId: designId('design1') })],
    });

    beforeEach(() => {
      mockPrintListReturn = createMockPrintList({
        rows: [
          {
            size: '2×2',
            height: heightUnits(3),
            binCount: 1,
            binIds: [binId('bin1')],
            labels: [],
            notes: '',
            needsSplit: false,
            pieces: [],
            totalPieces: 1,
            filament: 0.8,
            categoryIds: [categoryId('coral')],
            area: 4,
            costEstimate: 0.06,
            spoolPercentage: 0.2,
          },
        ],
        totalBins: 1,
      });
    });

    it('hides the shortcut when no bins are linked to a design', () => {
      render(<RightPanel />);

      expect(screen.queryByLabelText('Export layout (3D)')).not.toBeInTheDocument();
    });

    it('shows the shortcut when a bin is linked to a design', () => {
      mockUseBinInspector.mockReturnValue(createMockInspector({ layout: linkedLayout }));
      render(<RightPanel />);

      expect(screen.getByLabelText('Export layout (3D)')).toBeInTheDocument();
    });

    it('opens the export dialog through the view store', () => {
      mockUseBinInspector.mockReturnValue(createMockInspector({ layout: linkedLayout }));
      render(<RightPanel />);

      expect(useViewStore.getState().layoutExportOpen).toBe(false);
      fireEvent.click(screen.getByLabelText('Export layout (3D)'));

      expect(useViewStore.getState().layoutExportOpen).toBe(true);
    });
  });

  describe('print list - collapsible', () => {
    beforeEach(() => {
      mockPrintListReturn = createMockPrintList({
        rows: [
          {
            size: '2×2',
            height: heightUnits(3),
            binCount: 1,
            binIds: [binId('bin1')],
            labels: [],
            notes: '',
            needsSplit: false,
            pieces: [],
            totalPieces: 1,
            filament: 0.8,
            categoryIds: [categoryId('coral')],
            area: 4,
            costEstimate: 0.06,
            spoolPercentage: 0.2,
          },
        ],
        totalBins: 1,
      });
    });

    it('has aria-expanded attribute on toggle button', () => {
      render(<RightPanel />);

      const toggleButton = screen.getByRole('button', { name: /^bin list/i });
      expect(toggleButton).toHaveAttribute('aria-expanded', 'true');
    });

    it('collapses print list when toggle clicked', () => {
      render(<RightPanel />);

      const toggleButton = screen.getByRole('button', { name: /^bin list/i });
      fireEvent.click(toggleButton);

      expect(toggleButton).toHaveAttribute('aria-expanded', 'false');
    });

    it('expands print list when toggle clicked again', () => {
      render(<RightPanel />);

      const toggleButton = screen.getByRole('button', { name: /^bin list/i });
      fireEvent.click(toggleButton);
      expect(toggleButton).toHaveAttribute('aria-expanded', 'false');

      fireEvent.click(toggleButton);
      expect(toggleButton).toHaveAttribute('aria-expanded', 'true');
    });
  });

  describe('print list - splits', () => {
    const splitRow: EnhancedPrintRow = {
      size: '8×8',
      height: heightUnits(3),
      binCount: 1,
      binIds: [binId('bin1')],
      labels: [],
      notes: '',
      needsSplit: true,
      pieces: [{ width: gridUnits(4), depth: gridUnits(4), count: 4 }],
      totalPieces: 4,
      filament: 3.2,
      categoryIds: [categoryId('coral')],
      area: 64,
      costEstimate: 0.24,
      spoolPercentage: 1,
    };

    beforeEach(() => {
      mockPrintListReturn = createMockPrintList({
        rows: [splitRow],
        totalBins: 1,
        totalPieces: 4,
        hasAnySplits: true,
      });
    });

    it('shows Pcs column when splits exist', () => {
      render(<RightPanel />);

      expect(screen.getByTitle('Pieces after split')).toBeInTheDocument();
    });

    it('shows pieces count for split row', () => {
      render(<RightPanel />);

      expect(screen.getByText('4')).toBeInTheDocument();
    });

    it('shows warning icon for split row', () => {
      render(<RightPanel />);

      expect(screen.getByLabelText('Click to see split preview')).toBeInTheDocument();
    });

    it('expands split preview when row clicked', () => {
      render(<RightPanel />);

      fireEvent.click(screen.getByText('8×8'));

      expect(screen.getByTestId('split-preview')).toBeInTheDocument();
      expect(screen.getByText('Split into 4 pieces')).toBeInTheDocument();
    });

    it('collapses split preview when clicked again', () => {
      render(<RightPanel />);

      fireEvent.click(screen.getByText('8×8'));
      expect(screen.getByTestId('split-preview')).toBeInTheDocument();

      fireEvent.click(screen.getByText('8×8'));
      expect(screen.queryByTestId('split-preview')).not.toBeInTheDocument();
    });

    it('tells a screen reader whether the split preview is open', () => {
      render(<RightPanel />);
      const row = screen.getByText('8×8').closest('tr');
      if (!row) throw new Error('row not found');

      expect(row).toHaveAttribute('aria-expanded', 'false');
      fireEvent.keyDown(row, { key: 'Enter' });
      expect(row).toHaveAttribute('aria-expanded', 'true');
      expect(screen.getByTestId('split-preview')).toBeInTheDocument();
    });
  });

  describe('print list - what stays after the list is hidden', () => {
    const splitRow: EnhancedPrintRow = {
      size: '8×8',
      height: heightUnits(3),
      binCount: 1,
      binIds: [binId('bin1')],
      labels: [],
      notes: '',
      needsSplit: true,
      pieces: [{ width: gridUnits(4), depth: gridUnits(4), count: 4 }],
      totalPieces: 4,
      filament: 3.2,
      categoryIds: [categoryId('coral')],
      area: 64,
      costEstimate: 0.24,
      spoolPercentage: 1,
    };

    const hideAndShow = {
      'collapsed panel': () => {
        fireEvent.click(screen.getByRole('button', { name: 'Collapse right panel' }));
        expect(screen.queryByRole('button', { name: /^bin list/i })).not.toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: 'Expand right panel' }));
      },
      'History tab': () => {
        fireEvent.click(screen.getByRole('tab', { name: 'History' }));
        expect(screen.queryByRole('button', { name: /^bin list/i })).not.toBeInTheDocument();
        fireEvent.click(screen.getByRole('tab', { name: 'Inspector' }));
      },
    };
    const waysToHide = Object.entries(hideAndShow);

    const binListToggle = () => screen.getByRole('button', { name: /^bin list/i });
    const copyIcon = () =>
      screen.getByLabelText('Copy the list for a spreadsheet').querySelector('svg');

    beforeEach(() => {
      mockPrintListReturn = createMockPrintList({
        rows: [splitRow],
        totalBins: 1,
        totalPieces: 4,
        hasAnySplits: true,
      });
    });

    it.each(waysToHide)('keeps a closed list closed after the %s', (_way, run) => {
      render(<RightPanel />);
      fireEvent.click(binListToggle());

      run();

      expect(binListToggle()).toHaveAttribute('aria-expanded', 'false');
    });

    it.each(waysToHide)('keeps the split preview of a row open after the %s', (_way, run) => {
      render(<RightPanel />);
      fireEvent.click(screen.getByText('8×8'));

      run();

      expect(binListToggle()).toHaveAttribute('aria-expanded', 'true');
      expect(screen.getByTestId('split-preview')).toBeInTheDocument();
    });

    it.each(waysToHide)(
      'shows the copy check for its two seconds after the %s',
      async (_way, run) => {
        vi.useFakeTimers();
        try {
          render(<RightPanel />);
          await act(async () => {
            fireEvent.click(screen.getByLabelText('Copy the list for a spreadsheet'));
          });

          run();

          expect(copyIcon()).toHaveClass('text-success');
          act(() => vi.advanceTimersByTime(2000));
          expect(copyIcon()).not.toHaveClass('text-success');
        } finally {
          vi.useRealTimers();
        }
      }
    );
  });

  describe('print list - category indicators', () => {
    it('displays category color dot', () => {
      mockPrintListReturn = createMockPrintList({
        rows: [
          {
            size: '2×2',
            height: heightUnits(3),
            binCount: 1,
            binIds: [binId('bin1')],
            labels: [],
            notes: '',
            needsSplit: false,
            pieces: [],
            totalPieces: 1,
            filament: 0.8,
            categoryIds: [categoryId('coral')],
            area: 4,
            costEstimate: 0.06,
            spoolPercentage: 0.2,
          },
        ],
        totalBins: 1,
      });

      render(<RightPanel />);

      const categoryDot = screen.getByRole('img', { name: 'Coral' });
      expect(categoryDot).toHaveStyle({ backgroundColor: '#FF6B6B' });
    });

    it('shows +N indicator when more than 3 categories', () => {
      mockPrintListReturn = createMockPrintList({
        rows: [
          {
            size: '2×2',
            height: heightUnits(3),
            binCount: 4,
            binIds: [binId('bin1'), binId('bin2'), binId('bin3'), binId('bin4')],
            labels: [],
            notes: '',
            needsSplit: false,
            pieces: [],
            totalPieces: 4,
            filament: 3.2,
            categoryIds: [
              categoryId('coral'),
              categoryId('blue'),
              categoryId('cat3'),
              categoryId('cat4'),
              categoryId('cat5'),
            ],
            area: 4,
            costEstimate: 0.24,
            spoolPercentage: 1,
          },
        ],
        totalBins: 4,
      });

      render(<RightPanel />);

      expect(screen.getByText('+2')).toBeInTheDocument();
    });
  });

  describe('delete confirmation', () => {
    it('shows confirm dialog when deleteConfirmState is set', () => {
      mockUseBinInspector.mockReturnValue(
        createMockInspector({
          deleteConfirmState: {
            title: 'Delete Bin',
            message: 'Delete this 2×2 bin?',
          },
        })
      );

      render(<RightPanel />);

      expect(screen.getByTestId('confirm-dialog')).toBeInTheDocument();
      expect(screen.getByTestId('confirm-title')).toHaveTextContent('Delete Bin');
      expect(screen.getByTestId('confirm-message')).toHaveTextContent('Delete this 2×2 bin?');
    });

    it('calls confirmDelete when confirmed', () => {
      const mockConfirmDelete = vi.fn();
      mockUseBinInspector.mockReturnValue(
        createMockInspector({
          deleteConfirmState: {
            title: 'Delete Bin',
            message: 'Delete this 2×2 bin?',
          },
          confirmDelete: mockConfirmDelete,
        })
      );

      render(<RightPanel />);

      fireEvent.click(screen.getByText('Confirm Delete'));

      expect(mockConfirmDelete).toHaveBeenCalled();
    });

    it('calls cancelDelete when cancelled', () => {
      const mockCancelDelete = vi.fn();
      mockUseBinInspector.mockReturnValue(
        createMockInspector({
          deleteConfirmState: {
            title: 'Delete Bin',
            message: 'Delete this 2×2 bin?',
          },
          cancelDelete: mockCancelDelete,
        })
      );

      render(<RightPanel />);

      fireEvent.click(screen.getByText('Cancel Delete'));

      expect(mockCancelDelete).toHaveBeenCalled();
    });

    it('hides confirm dialog when deleteConfirmState is null', () => {
      mockUseBinInspector.mockReturnValue(
        createMockInspector({
          deleteConfirmState: null,
        })
      );

      render(<RightPanel />);

      expect(screen.queryByTestId('confirm-dialog')).not.toBeInTheDocument();
    });
  });

  describe('scroll shadow', () => {
    it('does not show shadow initially', () => {
      const { container } = render(<RightPanel />);

      // Shadow class is on the header wrapper (parent of the tab bar)
      const headerWrapper = container.querySelector('[class*="flex flex-col"][class*="border-b"]');
      expect(headerWrapper).not.toHaveClass('shadow-elevated');
    });

    it('shows shadow when scrolled', () => {
      const { container } = render(<RightPanel />);

      const scrollContainer = container.querySelector('[class*="overflow-y-auto"]');
      if (scrollContainer) {
        Object.defineProperty(scrollContainer, 'scrollTop', { value: 50, writable: true });
        fireEvent.scroll(scrollContainer);
      }

      // Shadow class is on the header wrapper (parent of the tab bar)
      const headerWrapper = container.querySelector('[class*="flex flex-col"][class*="border-b"]');
      expect(headerWrapper?.className).toContain('shadow');
    });
  });

  describe('accessibility', () => {
    it('has data-inspector attribute', () => {
      const { container } = render(<RightPanel />);

      expect(container.querySelector('[data-inspector]')).toBeInTheDocument();
    });

    it('has data-print-list attribute', () => {
      const { container } = render(<RightPanel />);

      expect(container.querySelector('[data-print-list]')).toBeInTheDocument();
    });

    it('collapse button has proper aria-label', () => {
      render(<RightPanel />);

      expect(screen.getByRole('button', { name: 'Collapse right panel' })).toBeInTheDocument();
    });

    it('expand button has proper aria-label when collapsed', () => {
      useViewStore.setState({ rightPanelCollapsed: true });
      render(<RightPanel />);

      expect(screen.getByRole('button', { name: 'Expand right panel' })).toBeInTheDocument();
    });

    it('copy button has proper aria-label', () => {
      mockPrintListReturn = createMockPrintList({
        rows: [
          {
            size: '2×2',
            height: heightUnits(3),
            binCount: 1,
            binIds: [binId('bin1')],
            labels: [],
            notes: '',
            needsSplit: false,
            pieces: [],
            totalPieces: 1,
            filament: 0.8,
            categoryIds: [categoryId('coral')],
            area: 4,
            costEstimate: 0.06,
            spoolPercentage: 0.2,
          },
        ],
        totalBins: 1,
      });

      render(<RightPanel />);

      expect(
        screen.getByRole('button', { name: 'Copy the list for a spreadsheet' })
      ).toBeInTheDocument();
    });
  });
});
