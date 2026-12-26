import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, render, screen, fireEvent } from '@testing-library/react';
import { Bin } from '@/features/grid-editor/components/Grid/Bin';
import { useLayoutStore, useSelectionStore, useViewStore, useInteractionStore } from '@/core/store';
import { useToastStore } from '@/core/store/toast';
import { useBinPulseStore } from '@/core/store/binPulse';
import { useSettingsStore } from '@/core/store/settings';
import { resetAllStores } from '@/test/testUtils';
import { binId, categoryId, designId, gridUnits, heightUnits, layerId, mm } from '@/core/types';
import { resetCustomBinsCache } from '@/features/bin-designer/hooks/useCustomBins';
import { upsertRegistryEntry } from '@/features/bin-designer/store/customBinRegistry';
// The shell composition root feeds the registry's split switches to the layout.
import '@/shell/registrations/LinkedRiseRegistration';
import type { Bin as BinType, BinId, Category, Drawer, Interaction, Layer } from '@/core/types';

vi.mock('@/shared/hooks/useResponsive', () => ({
  useResponsive: () => ({
    isMobile: false,
    isTablet: false,
    isDesktop: true,
    isTouchDevice: false,
    layoutMode: 'desktop' as const,
    viewportWidth: 1200,
  }),
}));

// Mock ResizeHandles to simplify testing
vi.mock('@/features/grid-editor/components/Grid/ResizeHandles', () => ({
  ResizeHandles: ({
    variant,
    onResizePointerDown,
  }: {
    variant: string;
    onResizePointerDown: (e: React.PointerEvent, handle: string) => void;
  }) => (
    <div data-testid={`resize-handles-${variant}`}>
      <button data-testid="resize-handle-se" onPointerDown={(e) => onResizePointerDown(e, 'se')}>
        SE Handle
      </button>
    </div>
  ),
}));

describe('Bin', () => {
  const mockOnStartDrag = vi.fn();
  const mockOnStartResize = vi.fn();

  const defaultBin: BinType = {
    id: binId('test-bin-1'),
    x: gridUnits(0),
    y: gridUnits(0),
    width: gridUnits(2),
    depth: gridUnits(2),
    height: heightUnits(3),
    layerId: layerId('layer-1'),
    category: categoryId('cat-1'),
    label: '',
    notes: '',
  };

  const defaultCategory: Category = {
    id: categoryId('cat-1'),
    name: 'Test Category',
    color: '#FF6B6B',
  };

  const defaultLayer: Layer = {
    id: layerId('layer-1'),
    name: 'Layer 1',
    height: heightUnits(3),
  };

  const defaultDrawer: Drawer = {
    width: gridUnits(10),
    depth: gridUnits(8),
    height: heightUnits(12),
  };

  const defaultProps = {
    bin: defaultBin,
    category: defaultCategory,
    drawer: defaultDrawer,
    cellSize: 32,
    gap: 2,
    halfGridMode: false,
    isGhost: false,
    isSelected: false,
    onStartDrag: mockOnStartDrag,
    onStartResize: mockOnStartResize,
  };

  beforeEach(() => {
    resetAllStores();
    vi.clearAllMocks();

    // Set up default layout state
    useLayoutStore.setState({
      layout: {
        version: '1.0',
        name: 'Test',
        drawer: defaultDrawer,
        printBedSize: mm(256),
        gridUnitMm: mm(42),
        heightUnitMm: mm(7),
        categories: [defaultCategory],
        layers: [defaultLayer],
        bins: [defaultBin],
      },
    });

    // Set up default UI state on focused stores (Bin.tsx uses these directly)
    useSelectionStore.setState({
      activeLayerId: layerId('layer-1'),
      activeCategoryId: categoryId('cat-1'),
      selectedBinIds: [],
      focusedBinId: null,
    });
    useViewStore.setState({
      highlightedCategoryId: null,
      highlightedRowLabel: null,
      highlightedColLabel: null,
    });
    useInteractionStore.setState({
      interaction: null,
      paintSize: null,
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('rendering', () => {
    it('renders bin with data-bin-id attribute', () => {
      const { container } = render(<Bin {...defaultProps} />);
      const binElement = container.querySelector('[data-bin-id="test-bin-1"]');
      expect(binElement).not.toBeNull();
    });

    it('renders dimensions text for bin', () => {
      render(<Bin {...defaultProps} />);
      expect(screen.getByText('2×2')).toBeInTheDocument();
    });

    it('renders bin with category color', () => {
      const { container } = render(<Bin {...defaultProps} />);
      const binElement = container.querySelector('[data-bin-id="test-bin-1"]');
      expect(binElement).toHaveStyle({ backgroundColor: '#FF6B6B' });
    });

    it('renders with default category color when no category provided', () => {
      const { container } = render(<Bin {...defaultProps} category={undefined} />);
      const binElement = container.querySelector('[data-bin-id="test-bin-1"]');
      expect(binElement).not.toBeNull();
    });

    it('applies correct grid positioning', () => {
      const { container } = render(<Bin {...defaultProps} />);
      const binElement = container.querySelector('[data-bin-id="test-bin-1"]');
      // Grid column starts at 1 (x+1), spans 2
      expect(binElement).toHaveStyle({ gridColumn: '1 / span 2' });
    });

    it('renders with grab cursor by default', () => {
      const { container } = render(<Bin {...defaultProps} />);
      const binElement = container.querySelector('[data-bin-id="test-bin-1"]');
      expect(binElement).toHaveStyle({ cursor: 'grab' });
    });
  });

  describe('labels', () => {
    it('displays label when provided', () => {
      const binWithLabel = { ...defaultBin, label: 'My Label' };
      render(<Bin {...defaultProps} bin={binWithLabel} />);
      expect(screen.getByText('My Label')).toBeInTheDocument();
    });

    it('displays dimensions text when no label', () => {
      render(<Bin {...defaultProps} />);
      expect(screen.getByText('2×2')).toBeInTheDocument();
    });

    it('shows dimensions as secondary text when label is shown', () => {
      const bigBin = { ...defaultBin, width: gridUnits(4), depth: gridUnits(4), label: 'Big Bin' };
      render(<Bin {...defaultProps} bin={bigBin} />);
      // Should show both label and dimensions
      expect(screen.getByText('Big Bin')).toBeInTheDocument();
      expect(screen.getByText('4×4')).toBeInTheDocument();
    });

    it('hides label text on very small bins', () => {
      const tinyBin = { ...defaultBin, width: gridUnits(1), depth: gridUnits(1) };
      const { container } = render(<Bin {...defaultProps} bin={tinyBin} cellSize={16} />);
      // Bin should render but text may not be visible
      expect(container.querySelector('[data-bin-id="test-bin-1"]')).not.toBeNull();
    });

    it('formats fractional dimensions correctly', () => {
      const fractionalBin = { ...defaultBin, width: gridUnits(1.5), depth: gridUnits(2.5) };
      render(<Bin {...defaultProps} bin={fractionalBin} />);
      expect(screen.getByText('1.5×2.5')).toBeInTheDocument();
    });
  });

  describe('selection states', () => {
    it('applies selection styling when selected', () => {
      const { container } = render(<Bin {...defaultProps} isSelected={true} />);
      const binElement = container.querySelector('[data-bin-id="test-bin-1"]');
      expect(binElement?.getAttribute('aria-pressed')).toBe('true');
    });

    it('applies unselected styling when not selected', () => {
      const { container } = render(<Bin {...defaultProps} isSelected={false} />);
      const binElement = container.querySelector('[data-bin-id="test-bin-1"]');
      expect(binElement?.getAttribute('aria-pressed')).toBe('false');
    });

    it('shows resize handles when selected', () => {
      render(<Bin {...defaultProps} isSelected={true} />);
      expect(screen.getByTestId('resize-handles-primary')).toBeInTheDocument();
    });

    it('does not show resize handles when not selected', () => {
      render(<Bin {...defaultProps} isSelected={false} />);
      expect(screen.queryByTestId('resize-handles-primary')).not.toBeInTheDocument();
    });

    it('draws a custom shape, takes clicks only on its cells and drops the resize handles', () => {
      // A 2u × 2u L: the back right grid unit is left out.
      const cellMask = {
        cols: 4,
        rows: 4,
        cells: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 1, 1, 0, 0] as (0 | 1)[],
      };
      const { container } = render(
        <Bin {...defaultProps} bin={{ ...defaultBin, cellMask }} isSelected={true} />
      );
      const box = container.querySelector<HTMLElement>('[data-bin-id="test-bin-1"]');
      expect(box?.style.pointerEvents).toBe('none');
      expect(box?.style.backgroundColor).toBe('transparent');
      const fill = screen.getByTestId('bin-shape-fill');
      expect(fill.style.pointerEvents).toBe('auto');
      expect(fill.style.clipPath).toMatch(/^url\("?#bin-shape-/);
      expect(screen.queryByTestId('resize-handles-primary')).not.toBeInTheDocument();

      fireEvent.pointerDown(fill, { button: 0, clientX: 4, clientY: 60, isPrimary: true });
      expect(mockOnStartDrag).toHaveBeenCalledWith(
        'test-bin-1',
        4,
        60,
        expect.any(Number),
        false,
        false
      );
    });

    it('hides resize handles during multi-select', () => {
      useSelectionStore.setState({ selectedBinIds: [binId('test-bin-1'), binId('test-bin-2')] });
      render(<Bin {...defaultProps} isSelected={true} />);
      expect(screen.queryByTestId('resize-handles-primary')).not.toBeInTheDocument();
    });
  });

  describe('size lock', () => {
    const lockedProps = { ...defaultProps, bin: { ...defaultBin, locked: true } };

    it('hides resize handles on a selected locked bin', () => {
      render(<Bin {...lockedProps} isSelected={true} />);
      expect(screen.queryByTestId('resize-handles-primary')).not.toBeInTheDocument();
    });

    it('shows a lock badge', () => {
      render(<Bin {...lockedProps} />);
      expect(screen.getByLabelText('Size locked')).toBeInTheDocument();
    });

    it('leaves an unlocked bin unmarked', () => {
      render(<Bin {...defaultProps} />);
      expect(screen.queryByLabelText('Size locked')).not.toBeInTheDocument();
    });

    it('announces the lock to screen readers', () => {
      const { container } = render(<Bin {...lockedProps} />);
      const binElement = container.querySelector('[data-bin-id="test-bin-1"]');
      expect(binElement?.getAttribute('aria-label')).toContain('size locked');
    });
  });

  describe('ghost bins', () => {
    it('applies ghost styling when isGhost is true', () => {
      const { container } = render(<Bin {...defaultProps} isGhost={true} />);
      const binElement = container.querySelector('[data-bin-id="test-bin-1"]');
      expect(binElement).toHaveStyle({ opacity: '0.3' });
    });

    it('disables pointer events on ghost bins', () => {
      const { container } = render(<Bin {...defaultProps} isGhost={true} />);
      const binElement = container.querySelector('[data-bin-id="test-bin-1"]');
      expect(binElement).toHaveStyle({ pointerEvents: 'none' });
    });

    it('uses default cursor for ghost bins', () => {
      const { container } = render(<Bin {...defaultProps} isGhost={true} />);
      const binElement = container.querySelector('[data-bin-id="test-bin-1"]');
      expect(binElement).toHaveStyle({ cursor: 'default' });
    });

    it('does not show text on ghost bins', () => {
      const bigBin = { ...defaultBin, width: gridUnits(4), depth: gridUnits(4) };
      render(<Bin {...defaultProps} bin={bigBin} isGhost={true} />);
      // Ghost bins should not show dimensions text
      expect(screen.queryByText('4×4')).not.toBeInTheDocument();
    });
  });

  describe('design pulse', () => {
    const pulses = (container: HTMLElement) => container.querySelectorAll('[data-bin-pulse]');

    it('pulses only the bins that took a change', () => {
      useBinPulseStore.setState({ pulsing: new Set([binId('other')]) });
      const { container } = render(<Bin {...defaultProps} />);
      expect(pulses(container)).toHaveLength(0);

      useBinPulseStore.setState({ pulsing: new Set([defaultBin.id]) });
      render(<Bin {...defaultProps} />, { container });
      expect(pulses(container)).toHaveLength(1);
    });

    it('does not pulse a ghost', () => {
      useBinPulseStore.setState({ pulsing: new Set([defaultBin.id]) });
      const { container } = render(<Bin {...defaultProps} isGhost={true} />);
      expect(pulses(container)).toHaveLength(0);
    });

    it('pulses a shaped bin inside its shape', () => {
      useBinPulseStore.setState({ pulsing: new Set([defaultBin.id]) });
      const shaped = {
        ...defaultBin,
        cellMask: {
          cols: 4,
          rows: 4,
          cells: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 1, 1, 0, 0] as (0 | 1)[],
        },
      };
      const { container } = render(<Bin {...defaultProps} bin={shaped} />);
      const [pulse] = pulses(container);
      expect(pulses(container)).toHaveLength(1);
      expect((pulse as HTMLElement).style.clipPath).toContain('#bin-shape-');
    });
  });

  describe('resting badge', () => {
    const upperLayer: Layer = { id: layerId('layer-2'), name: 'Layer 2', height: heightUnits(3) };
    const upperBin: BinType = { ...defaultBin, id: binId('upper'), layerId: upperLayer.id };
    const seed = (bins: BinType[]): void => {
      const { layout } = useLayoutStore.getState();
      useLayoutStore.setState({ layout: { ...layout, layers: [defaultLayer, upperLayer], bins } });
    };

    it('marks a bin resting on another with its height above the plate', () => {
      seed([defaultBin, upperBin]);
      render(<Bin {...defaultProps} bin={upperBin} />);
      expect(screen.getByTestId('resting-badge')).toHaveTextContent('on 3u');
      expect(
        screen.getByRole('button', { name: /resting 3u above the plate/ })
      ).toBeInTheDocument();
    });

    it('shows no badge for a bin on the plate, whatever its height', () => {
      const tallBin = { ...defaultBin, height: heightUnits(9) };
      seed([tallBin]);
      render(<Bin {...defaultProps} bin={tallBin} />);
      expect(screen.queryByTestId('resting-badge')).not.toBeInTheDocument();
    });

    it('flags a bin whose base is only partly supported', () => {
      const narrow = { ...defaultBin, width: gridUnits(1) };
      seed([narrow, upperBin]);
      render(<Bin {...defaultProps} bin={upperBin} />);
      expect(screen.getByTestId('resting-badge')).toHaveTextContent('⚠');
      expect(
        screen.getByRole('button', { name: /part of its base unsupported/ })
      ).toBeInTheDocument();
    });

    it('leaves ghost bins unbadged', () => {
      seed([defaultBin, upperBin]);
      render(<Bin {...defaultProps} bin={upperBin} isGhost={true} />);
      expect(screen.queryByTestId('resting-badge')).not.toBeInTheDocument();
    });
  });

  describe('slant badge', () => {
    const SLANT = { angleDeg: 45, side: 'back' as const };
    const seed = (bins: BinType[]): void => {
      const { layout } = useLayoutStore.getState();
      useLayoutStore.setState({ layout: { ...layout, layers: [defaultLayer], bins } });
    };
    const slanted = (endSupport?: true): BinType => ({
      ...defaultBin,
      height: heightUnits(6),
      slant: { ...SLANT, ...(endSupport ? { endSupport } : {}) },
    });

    it('flags a slanted bin whose row needs attention', () => {
      seed([slanted()]);
      render(<Bin {...defaultProps} bin={slanted()} />);
      expect(screen.getByLabelText('Slant needs attention')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /slant needs attention/ })).toBeInTheDocument();
    });

    it('shows only the lean for a row that ends on its support', () => {
      seed([slanted(true)]);
      render(<Bin {...defaultProps} bin={slanted(true)} />);
      expect(screen.getByLabelText('Slant (Back)')).toBeInTheDocument();
      expect(screen.queryByLabelText('Slant needs attention')).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: /slant \(Back\)/ })).toBeInTheDocument();
    });

    it('leaves ghost bins unbadged', () => {
      seed([slanted()]);
      render(<Bin {...defaultProps} bin={slanted()} isGhost={true} />);
      expect(screen.queryByLabelText('Slant needs attention')).not.toBeInTheDocument();
    });
  });

  describe('print split indicator', () => {
    it('shows split badge when bin exceeds print bed size', () => {
      // Set up a bin larger than max grid units (256mm / 42mm ≈ 6 units)
      const largeBin = { ...defaultBin, width: gridUnits(7), depth: gridUnits(7) };
      render(<Bin {...defaultProps} bin={largeBin} />);
      expect(screen.getByText('Split')).toBeInTheDocument();
    });

    it('does not show split badge for small bins', () => {
      render(<Bin {...defaultProps} />);
      expect(screen.queryByText('Split')).not.toBeInTheDocument();
    });

    it('says oversized, not split, when the design prints it in one piece', () => {
      localStorage.clear();
      resetCustomBinsCache();
      const id = designId('whole');
      upsertRegistryEntry({
        id,
        name: 'Whole',
        width: 7,
        depth: 7,
        height: 3,
        splitToFitBed: false,
        updatedAt: '2026-11-12T00:00:00.000Z',
      });
      const largeBin = {
        ...defaultBin,
        width: gridUnits(7),
        depth: gridUnits(7),
        linkedDesignId: id,
      };
      render(<Bin {...defaultProps} bin={largeBin} />);
      expect(screen.queryByText('Split')).not.toBeInTheDocument();
      expect(screen.getByTitle('Exceeds print size, prints in one piece')).toHaveTextContent(
        'Oversized'
      );
    });

    // The chip sits on the category colour, so it brings its own ground.
    it('marks the bin with a chip that paints its own ground, label or not', () => {
      const largeBin = { ...defaultBin, width: gridUnits(7), depth: gridUnits(7) };
      const { rerender } = render(<Bin {...defaultProps} bin={largeBin} />);
      expect(screen.getByTitle('Exceeds print size, will be split')).toHaveClass('bg-black/70');

      rerender(<Bin {...defaultProps} bin={{ ...largeBin, label: 'Spatulas' }} />);
      expect(screen.getByLabelText('Exceeds print size, will be split')).toHaveClass('bg-black/70');
    });
  });

  describe('pointer events', () => {
    it('calls onStartDrag on pointer down', () => {
      const { container } = render(<Bin {...defaultProps} />);
      const binElement = container.querySelector('[data-bin-id="test-bin-1"]');

      fireEvent.pointerDown(binElement!, {
        button: 0,
        clientX: 100,
        clientY: 100,
        isPrimary: true,
      });

      expect(mockOnStartDrag).toHaveBeenCalledWith(
        'test-bin-1',
        100,
        100,
        expect.any(Number),
        false, // duplicate flag
        false // swap mode flag
      );
    });

    it('does not respond to pointer events on ghost bins', () => {
      const { container } = render(<Bin {...defaultProps} isGhost={true} />);
      const binElement = container.querySelector('[data-bin-id="test-bin-1"]');

      fireEvent.pointerDown(binElement!, {
        button: 0,
        clientX: 100,
        clientY: 100,
        isPrimary: true,
      });

      expect(mockOnStartDrag).not.toHaveBeenCalled();
    });

    it('ignores non-primary pointer events', () => {
      const { container } = render(<Bin {...defaultProps} />);
      const binElement = container.querySelector('[data-bin-id="test-bin-1"]');

      fireEvent.pointerDown(binElement!, { button: 0, isPrimary: false });

      expect(mockOnStartDrag).not.toHaveBeenCalled();
    });

    it('ignores right-click for drag', () => {
      const { container } = render(<Bin {...defaultProps} />);
      const binElement = container.querySelector('[data-bin-id="test-bin-1"]');

      fireEvent.pointerDown(binElement!, { button: 2, isPrimary: true });

      expect(mockOnStartDrag).not.toHaveBeenCalled();
    });

    it('selects bin on click when not selected', () => {
      const setSelectedBinSpy = vi.fn();
      useSelectionStore.setState({ setSelectedBin: setSelectedBinSpy });

      const { container } = render(<Bin {...defaultProps} isSelected={false} />);
      const binElement = container.querySelector('[data-bin-id="test-bin-1"]');

      fireEvent.pointerDown(binElement!, {
        button: 0,
        clientX: 100,
        clientY: 100,
        isPrimary: true,
      });

      expect(setSelectedBinSpy).toHaveBeenCalledWith('test-bin-1');
    });

    it('starts duplicate drag with Alt key', () => {
      const { container } = render(<Bin {...defaultProps} />);
      const binElement = container.querySelector('[data-bin-id="test-bin-1"]');

      fireEvent.pointerDown(binElement!, {
        button: 0,
        clientX: 100,
        clientY: 100,
        isPrimary: true,
        altKey: true,
      });

      expect(mockOnStartDrag).toHaveBeenCalledWith(
        'test-bin-1',
        100,
        100,
        expect.any(Number),
        true, // duplicate flag
        false // swap mode flag (not active)
      );
    });

    it('starts swap mode drag with Shift key', () => {
      const { container } = render(<Bin {...defaultProps} />);
      const binElement = container.querySelector('[data-bin-id="test-bin-1"]');

      fireEvent.pointerDown(binElement!, {
        button: 0,
        clientX: 100,
        clientY: 100,
        isPrimary: true,
        shiftKey: true,
      });

      expect(mockOnStartDrag).toHaveBeenCalledWith(
        'test-bin-1',
        100,
        100,
        expect.any(Number),
        false, // duplicate flag (not active)
        true // swap mode flag
      );
    });

    it('toggles selection with Ctrl+click', () => {
      const toggleSelectionSpy = vi.fn();
      useSelectionStore.setState({ toggleSelection: toggleSelectionSpy });

      const { container } = render(<Bin {...defaultProps} />);
      const binElement = container.querySelector('[data-bin-id="test-bin-1"]');

      fireEvent.pointerDown(binElement!, { button: 0, ctrlKey: true, isPrimary: true });

      expect(toggleSelectionSpy).toHaveBeenCalledWith('test-bin-1');
    });

    it('toggles selection with Cmd+click', () => {
      const toggleSelectionSpy = vi.fn();
      useSelectionStore.setState({ toggleSelection: toggleSelectionSpy });

      const { container } = render(<Bin {...defaultProps} />);
      const binElement = container.querySelector('[data-bin-id="test-bin-1"]');

      fireEvent.pointerDown(binElement!, { button: 0, metaKey: true, isPrimary: true });

      expect(toggleSelectionSpy).toHaveBeenCalledWith('test-bin-1');
    });

    // Note: Shift+click now triggers swap mode drag instead of adding to selection.
    // The swap mode behavior is tested in 'starts swap mode drag with Shift key' above.

    it('sets hover state on mouse enter (non-touch device)', () => {
      const { container } = render(<Bin {...defaultProps} />);
      const binElement = container.querySelector('[data-bin-id="test-bin-1"]');

      // Mouse enter should trigger hover state
      fireEvent.mouseEnter(binElement!);

      // The component uses internal state for hover, so we can't easily verify it
      // But we're testing that the handler runs without errors
      expect(binElement).toBeInTheDocument();
    });

    it('clears hover state on mouse leave', () => {
      const { container } = render(<Bin {...defaultProps} />);
      const binElement = container.querySelector('[data-bin-id="test-bin-1"]');

      // Mouse enter then leave
      fireEvent.mouseEnter(binElement!);
      fireEvent.mouseLeave(binElement!);

      expect(binElement).toBeInTheDocument();
    });
  });

  describe('context menu', () => {
    it('shows context menu on right-click', () => {
      const showContextMenuSpy = vi.fn();
      useViewStore.setState({ showContextMenu: showContextMenuSpy });

      const { container } = render(<Bin {...defaultProps} />);
      const binElement = container.querySelector('[data-bin-id="test-bin-1"]');

      fireEvent.contextMenu(binElement!, { clientX: 100, clientY: 100 });

      expect(showContextMenuSpy).toHaveBeenCalledWith(['test-bin-1'], { x: 100, y: 100 }, 'grid');
    });

    it('selects bin before showing context menu if not selected', () => {
      const setSelectedBinSpy = vi.fn();
      const showContextMenuSpy = vi.fn();
      useSelectionStore.setState({ setSelectedBin: setSelectedBinSpy });
      useViewStore.setState({ showContextMenu: showContextMenuSpy });

      const { container } = render(<Bin {...defaultProps} isSelected={false} />);
      const binElement = container.querySelector('[data-bin-id="test-bin-1"]');

      fireEvent.contextMenu(binElement!, { clientX: 100, clientY: 100 });

      expect(setSelectedBinSpy).toHaveBeenCalledWith('test-bin-1');
      expect(showContextMenuSpy).toHaveBeenCalled();
    });

    it('does not show context menu on ghost bins', () => {
      const showContextMenuSpy = vi.fn();
      useViewStore.setState({ showContextMenu: showContextMenuSpy });

      const { container } = render(<Bin {...defaultProps} isGhost={true} />);
      const binElement = container.querySelector('[data-bin-id="test-bin-1"]');

      fireEvent.contextMenu(binElement!, { clientX: 100, clientY: 100 });

      expect(showContextMenuSpy).not.toHaveBeenCalled();
    });
  });

  describe('double-click', () => {
    it('shows quick label on double-click', () => {
      const showQuickLabelSpy = vi.fn();
      useSelectionStore.setState({ showQuickLabel: showQuickLabelSpy });

      const { container } = render(<Bin {...defaultProps} />);
      const binElement = container.querySelector('[data-bin-id="test-bin-1"]');

      fireEvent.doubleClick(binElement!);

      expect(showQuickLabelSpy).toHaveBeenCalledWith('test-bin-1');
    });

    it('selects bin on double-click if not selected', () => {
      const setSelectedBinSpy = vi.fn();
      useSelectionStore.setState({ setSelectedBin: setSelectedBinSpy });

      const { container } = render(<Bin {...defaultProps} isSelected={false} />);
      const binElement = container.querySelector('[data-bin-id="test-bin-1"]');

      fireEvent.doubleClick(binElement!);

      expect(setSelectedBinSpy).toHaveBeenCalledWith('test-bin-1');
    });

    it('does not respond to double-click on ghost bins', () => {
      const showQuickLabelSpy = vi.fn();
      useSelectionStore.setState({ showQuickLabel: showQuickLabelSpy });

      const { container } = render(<Bin {...defaultProps} isGhost={true} />);
      const binElement = container.querySelector('[data-bin-id="test-bin-1"]');

      fireEvent.doubleClick(binElement!);

      expect(showQuickLabelSpy).not.toHaveBeenCalled();
    });
  });

  describe('resize handles', () => {
    it('calls onStartResize when resize handle is clicked', () => {
      render(<Bin {...defaultProps} isSelected={true} />);

      const resizeHandle = screen.getByTestId('resize-handle-se');
      fireEvent.pointerDown(resizeHandle, { button: 0, isPrimary: true, pointerId: 5 });

      expect(mockOnStartResize).toHaveBeenCalledWith('test-bin-1', 'se', 5);
    });

    it('hides resize handles during interaction', () => {
      useInteractionStore.setState({
        interaction: {
          type: 'drag',
          binIds: [binId('test-bin-1')],
          startCoord: { x: gridUnits(0), y: gridUnits(0) },
          currentCoord: { x: gridUnits(1), y: gridUnits(1) },
          valid: true,
          isOverGrid: true,
        },
      });

      render(<Bin {...defaultProps} isSelected={true} />);

      expect(screen.queryByTestId('resize-handles-primary')).not.toBeInTheDocument();
    });

    it('keeps the handles on the bin being resized, and hides them for any other interaction', () => {
      const resizing = (id: string): Interaction => ({
        type: 'resize',
        binIds: [binId(id)],
        handle: 'se',
        startRects: new Map(),
        currentRects: new Map(),
        valid: true,
      });
      const handles = () => screen.queryByTestId('resize-handles-primary');
      const interact = (interaction: Interaction | null) =>
        act(() => useInteractionStore.getState().setInteraction(interaction));
      render(<Bin {...defaultProps} isSelected={true} />);

      interact(resizing('test-bin-1'));
      expect(handles()).toBeInTheDocument();

      interact(resizing('other-bin'));
      expect(handles()).not.toBeInTheDocument();

      interact({
        type: 'draw',
        start: { x: gridUnits(0), y: gridUnits(0) },
        current: { x: gridUnits(1), y: gridUnits(1) },
      });
      expect(handles()).not.toBeInTheDocument();

      interact(null);
      expect(handles()).toBeInTheDocument();
    });

    it('hides the hover handles of an unselected bin during an interaction', () => {
      const { container } = render(<Bin {...defaultProps} />);
      const bin = container.querySelector('[data-bin-id="test-bin-1"]');
      if (bin === null) throw new Error('the bin did not render');
      fireEvent.mouseEnter(bin);
      expect(screen.getByTestId('resize-handles-ghost')).toBeInTheDocument();

      act(() =>
        useInteractionStore.getState().setInteraction({
          type: 'draw',
          start: { x: gridUnits(0), y: gridUnits(0) },
          current: { x: gridUnits(1), y: gridUnits(1) },
        })
      );
      expect(screen.queryByTestId('resize-handles-ghost')).not.toBeInTheDocument();
    });
  });

  describe('paint mode', () => {
    it('exits paint mode when bin is clicked', () => {
      const setPaintSizeSpy = vi.fn();
      useInteractionStore.setState({
        paintSize: { width: 2, depth: 2 },
        setPaintSize: setPaintSizeSpy,
      });

      const { container } = render(<Bin {...defaultProps} />);
      const binElement = container.querySelector('[data-bin-id="test-bin-1"]');

      fireEvent.pointerDown(binElement!, {
        button: 0,
        clientX: 100,
        clientY: 100,
        isPrimary: true,
      });

      expect(setPaintSizeSpy).toHaveBeenCalledWith(null);
    });
  });

  describe('category highlighting', () => {
    it('applies highlight styling when category is highlighted', () => {
      useViewStore.setState({ highlightedCategoryId: categoryId('cat-1') });

      const { container } = render(<Bin {...defaultProps} />);
      const binElement = container.querySelector('[data-bin-id="test-bin-1"]');

      // Should have highlight box shadow
      expect(binElement).not.toBeNull();
      // Can check for elevated z-index when highlighted
      const style = binElement?.getAttribute('style');
      expect(style).toContain('z-index');
    });

    it('reduces opacity when other category is highlighted', () => {
      useViewStore.setState({ highlightedCategoryId: categoryId('other-cat') });

      const { container } = render(<Bin {...defaultProps} />);
      const binElement = container.querySelector('[data-bin-id="test-bin-1"]');

      expect(binElement).toHaveStyle({ opacity: '0.4' });
    });
  });

  describe('row/column highlighting', () => {
    it('highlights bin when row label is hovered', () => {
      useViewStore.setState({ highlightedRowLabel: 1 }); // Row 1 = y: 0

      const { container } = render(<Bin {...defaultProps} />);
      const binElement = container.querySelector('[data-bin-id="test-bin-1"]');

      expect(binElement).not.toBeNull();
    });

    it('highlights bin when column label is hovered', () => {
      useViewStore.setState({ highlightedColLabel: 1 }); // Col 1 = x: 0

      const { container } = render(<Bin {...defaultProps} />);
      const binElement = container.querySelector('[data-bin-id="test-bin-1"]');

      expect(binElement).not.toBeNull();
    });

    it('reduces opacity when other row is highlighted', () => {
      useViewStore.setState({ highlightedRowLabel: 5 }); // Row 5, bin is at y: 0-2

      const { container } = render(<Bin {...defaultProps} />);
      const binElement = container.querySelector('[data-bin-id="test-bin-1"]');

      expect(binElement).toHaveStyle({ opacity: '0.6' });
    });
  });

  describe('focus state', () => {
    it('sets focused bin on focus', () => {
      const setFocusedBinSpy = vi.fn();
      useSelectionStore.setState({ setFocusedBin: setFocusedBinSpy });

      const { container } = render(<Bin {...defaultProps} />);
      const binElement = container.querySelector('[data-bin-id="test-bin-1"]');

      fireEvent.focus(binElement!);

      expect(setFocusedBinSpy).toHaveBeenCalledWith('test-bin-1');
    });

    it('clears focused bin on blur', () => {
      const setFocusedBinSpy = vi.fn();
      useSelectionStore.setState({
        focusedBinId: binId('test-bin-1'),
        setFocusedBin: setFocusedBinSpy,
      });

      const { container } = render(<Bin {...defaultProps} />);
      const binElement = container.querySelector('[data-bin-id="test-bin-1"]');

      fireEvent.blur(binElement!);

      expect(setFocusedBinSpy).toHaveBeenCalledWith(null);
    });

    it('is not focusable when ghost', () => {
      const { container } = render(<Bin {...defaultProps} isGhost={true} />);
      const binElement = container.querySelector('[data-bin-id="test-bin-1"]');

      expect(binElement).toHaveAttribute('tabindex', '-1');
    });

    it('is focusable when not ghost', () => {
      const { container } = render(<Bin {...defaultProps} isGhost={false} />);
      const binElement = container.querySelector('[data-bin-id="test-bin-1"]');

      expect(binElement).toHaveAttribute('tabindex', '0');
    });
  });

  describe('accessibility', () => {
    it('has correct aria-label', () => {
      const { container } = render(<Bin {...defaultProps} />);
      const binElement = container.querySelector('[data-bin-id="test-bin-1"]');

      expect(binElement).toHaveAttribute('aria-label', 'Bin 2 by 2, category Test Category');
    });

    it('includes label in aria-label when present', () => {
      const binWithLabel = { ...defaultBin, label: 'Screws' };
      const { container } = render(<Bin {...defaultProps} bin={binWithLabel} />);
      const binElement = container.querySelector('[data-bin-id="test-bin-1"]');

      expect(binElement).toHaveAttribute(
        'aria-label',
        'Bin 2 by 2, labeled Screws, category Test Category'
      );
    });

    it('has role="button"', () => {
      const { container } = render(<Bin {...defaultProps} />);
      const binElement = container.querySelector('[data-bin-id="test-bin-1"]');

      expect(binElement).toHaveAttribute('role', 'button');
    });
  });

  describe('fractional drawer positioning', () => {
    it('handles fractional drawer width', () => {
      const fractionalDrawer = { ...defaultDrawer, width: gridUnits(10.5) };
      const { container } = render(<Bin {...defaultProps} drawer={fractionalDrawer} />);
      const binElement = container.querySelector('[data-bin-id="test-bin-1"]');
      expect(binElement).not.toBeNull();
    });

    it('handles fractional drawer depth', () => {
      const fractionalDrawer = { ...defaultDrawer, depth: gridUnits(8.5) };
      const { container } = render(<Bin {...defaultProps} drawer={fractionalDrawer} />);
      const binElement = container.querySelector('[data-bin-id="test-bin-1"]');
      expect(binElement).not.toBeNull();
    });

    it('handles fractionalEdgeX start position', () => {
      const fractionalDrawer = {
        ...defaultDrawer,
        width: gridUnits(10.5),
        fractionalEdgeX: 'start' as const,
      };
      const { container } = render(<Bin {...defaultProps} drawer={fractionalDrawer} />);
      const binElement = container.querySelector('[data-bin-id="test-bin-1"]');
      expect(binElement).not.toBeNull();
    });

    it('handles fractionalEdgeY start position', () => {
      const fractionalDrawer = {
        ...defaultDrawer,
        depth: gridUnits(8.5),
        fractionalEdgeY: 'start' as const,
      };
      const { container } = render(<Bin {...defaultProps} drawer={fractionalDrawer} />);
      const binElement = container.querySelector('[data-bin-id="test-bin-1"]');
      expect(binElement).not.toBeNull();
    });
  });

  describe('toast hints', () => {
    it('shows resize hint on first selection', () => {
      // Ensure hint is not yet dismissed
      useSettingsStore.setState((state) => ({
        settings: { ...state.settings, dismissedHints: [] },
      }));

      const addToastSpy = vi.fn();
      useToastStore.setState({ addToast: addToastSpy });

      const { container } = render(<Bin {...defaultProps} isSelected={false} />);
      const binElement = container.querySelector('[data-bin-id="test-bin-1"]');

      fireEvent.pointerDown(binElement!, {
        button: 0,
        clientX: 100,
        clientY: 100,
        isPrimary: true,
      });

      expect(addToastSpy).toHaveBeenCalledWith('Tip: Drag the handles to resize', 'info');
    });

    it('does not show resize hint after first time', () => {
      // Mark the hint as already dismissed
      useSettingsStore.setState((state) => ({
        settings: { ...state.settings, dismissedHints: ['bin-resize'] },
      }));

      const addToastSpy = vi.fn();
      useToastStore.setState({ addToast: addToastSpy });

      const { container } = render(<Bin {...defaultProps} isSelected={false} />);
      const binElement = container.querySelector('[data-bin-id="test-bin-1"]');

      fireEvent.pointerDown(binElement!, {
        button: 0,
        clientX: 100,
        clientY: 100,
        isPrimary: true,
      });

      expect(addToastSpy).not.toHaveBeenCalled();
    });
  });

  describe('drag state', () => {
    it('reduces opacity when being dragged', () => {
      useInteractionStore.setState({
        interaction: {
          type: 'drag',
          binIds: [binId('test-bin-1')],
          startCoord: { x: gridUnits(0), y: gridUnits(0) },
          currentCoord: { x: gridUnits(1), y: gridUnits(1) },
          valid: true,
          isOverGrid: true,
        },
      });

      const { container } = render(<Bin {...defaultProps} />);
      const binElement = container.querySelector('[data-bin-id="test-bin-1"]');

      expect(binElement).toHaveStyle({ opacity: '0.5' });
    });

    it('disables pointer events when being dragged', () => {
      useInteractionStore.setState({
        interaction: {
          type: 'drag',
          binIds: [binId('test-bin-1')],
          startCoord: { x: gridUnits(0), y: gridUnits(0) },
          currentCoord: { x: gridUnits(1), y: gridUnits(1) },
          valid: true,
          isOverGrid: true,
        },
      });

      const { container } = render(<Bin {...defaultProps} />);
      const binElement = container.querySelector('[data-bin-id="test-bin-1"]');

      expect(binElement).toHaveStyle({ pointerEvents: 'none' });
    });

    it('fades every bin of a group drag, and no bin outside it', () => {
      const [first, second, outside] = ['first', 'second', 'outside'].map((id) => ({
        ...defaultBin,
        id: binId(id),
      }));
      const { container } = render(
        <>
          <Bin {...defaultProps} bin={first} isSelected={true} />
          <Bin {...defaultProps} bin={second} isSelected={true} />
          <Bin {...defaultProps} bin={outside} />
        </>
      );
      const styleOf = (id: BinId) => {
        const element = container.querySelector<HTMLElement>(`[data-bin-id="${id}"]`);
        return { opacity: element?.style.opacity, pointerEvents: element?.style.pointerEvents };
      };
      const atRest = [first.id, second.id, outside.id].map(styleOf);

      act(() =>
        useInteractionStore.getState().setInteraction({
          type: 'drag',
          binIds: [first.id, second.id],
          startCoord: { x: gridUnits(0), y: gridUnits(0) },
          currentCoord: { x: gridUnits(1), y: gridUnits(1) },
          valid: true,
          isOverGrid: true,
        })
      );
      const dragged = { opacity: '0.5', pointerEvents: 'none' };
      expect(styleOf(first.id)).toEqual(dragged);
      expect(styleOf(second.id)).toEqual(dragged);
      expect(styleOf(outside.id)).toEqual(atRest[2]);

      act(() => useInteractionStore.getState().setInteraction(null));
      expect([first.id, second.id, outside.id].map(styleOf)).toEqual(atRest);
    });
  });
});
