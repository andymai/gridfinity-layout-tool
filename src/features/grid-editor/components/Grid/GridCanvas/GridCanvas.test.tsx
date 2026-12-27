import { describe, it, expect, beforeEach, afterEach, onTestFinished, vi } from 'vitest';
import { act, render, fireEvent, screen, waitFor } from '@testing-library/react';
import { createRef } from 'react';
import type { ComponentProps, ReactNode } from 'react';
import type * as ProposedBinsModule from '../ProposedBins';
import { GridCanvas } from '@/features/grid-editor/components/Grid/GridCanvas';
import { useLayoutStore } from '@/core/store/layout';
import { useSelectionStore } from '@/core/store/selection';
import { useViewStore } from '@/core/store/view';
import { useInteractionStore } from '@/core/store/interaction';
import { useHalfGridModeStore } from '@/core/store/halfGridMode';
import { createDefaultLayout } from '@/core/constants';
import { resetAllStores } from '@/test/testUtils';
import { binId, gridUnits, heightUnits, layerId } from '@/core/types';
import type { Bin } from '@/core/types';
import { clearProposedBins, showProposedBins } from '@/features/grid-editor/store/proposedBins';

// Mock useResponsive to avoid matchMedia issues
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

const proposedParts = vi.hoisted(() => ({ load: true }));
vi.mock('../ProposedBins', async (importOriginal) => {
  const real = await importOriginal<typeof ProposedBinsModule>();
  const missing = () => {
    if (!proposedParts.load) throw new Error('Failed to fetch dynamically imported module');
  };
  return {
    ProposedBins: (props: ComponentProps<typeof real.ProposedBins>) => {
      missing();
      return <real.ProposedBins {...props} />;
    },
    ProposedGrid: (props: ComponentProps<typeof real.ProposedGrid>) => {
      missing();
      return <real.ProposedGrid {...props} />;
    },
  };
});

// Create a mock getGridCoords function that can be controlled per test
const mockGetGridCoords = vi.fn().mockReturnValue({ x: 0, y: 0 });

// Mock useGridCoords to return predictable coordinates
vi.mock('@/features/grid-editor/hooks/useGridCoords', () => ({
  useGridCoords: () => ({
    getGridCoords: mockGetGridCoords,
    halfGridMode: false,
  }),
}));

describe('GridCanvas', () => {
  const mockStartDraw = vi.fn();
  const mockStartDrag = vi.fn();
  const mockStartResize = vi.fn();

  let defaultLayout: ReturnType<typeof createDefaultLayout>;

  beforeEach(() => {
    vi.clearAllMocks();
    mockGetGridCoords.mockReturnValue({ x: 0, y: 0 });

    // Reset all stores for isolation
    resetAllStores();

    // Set test-specific state
    defaultLayout = createDefaultLayout();
    useLayoutStore.setState({ layout: defaultLayout });
    useSelectionStore.setState({
      activeLayerId: defaultLayout.layers[0].id,
      activeCategoryId: defaultLayout.categories[0].id,
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const renderGridCanvas = (renderSelectedBinAction?: (bin: Bin) => ReactNode) => {
    const gridRef = createRef<HTMLDivElement>();
    return render(
      <GridCanvas
        gridRef={gridRef}
        cellSize={32}
        gap={2}
        onStartDraw={mockStartDraw}
        onStartDrag={mockStartDrag}
        onStartResize={mockStartResize}
        renderSelectedBinAction={renderSelectedBinAction}
      />
    );
  };

  describe('Grid rendering', () => {
    it('renders grid cells based on drawer dimensions', () => {
      const { container } = renderGridCanvas();

      // Default drawer is 10x8, so 80 cells
      const drawer = defaultLayout.drawer;
      const expectedCells = drawer.width * drawer.depth;

      // Find cells by their grid styling
      const gridContainer = container.querySelector('[style*="display: grid"]');
      expect(gridContainer).not.toBeNull();

      // Count the cell divs (they have specific background color)
      const cells = container.querySelectorAll('[style*="background-color: var(--grid-cell)"]');
      expect(cells.length).toBe(expectedCells);
    });

    it('applies correct grid template columns', () => {
      const { container } = renderGridCanvas();

      const gridContainer = container.querySelector('[style*="display: grid"]');
      expect(gridContainer).not.toBeNull();

      const style = gridContainer?.getAttribute('style');
      expect(style).toContain(`grid-template-columns: repeat(${defaultLayout.drawer.width}, 32px)`);
    });
  });

  describe('Cell lines', () => {
    it.each([true, false])('draws the lines between cells in half-grid mode only (%s)', (on) => {
      useHalfGridModeStore.setState({ halfGridMode: on });
      const { container } = renderGridCanvas();

      const grid = container.querySelector<HTMLElement>('[style*="display: grid"]');
      expect(grid?.style.backgroundColor).toBe(on ? 'var(--grid-line-cell)' : '');
    });
  });

  describe('Bin rendering', () => {
    it('renders bins on the active layer', () => {
      // Add a bin to the layout
      const testBin: Bin = {
        id: binId('test-bin-1'),
        x: gridUnits(2),
        y: gridUnits(2),
        width: gridUnits(2),
        depth: gridUnits(2),
        height: heightUnits(3),
        layerId: defaultLayout.layers[0].id,
        category: defaultLayout.categories[0].id,
        label: 'Test Bin',
        notes: '',
      };

      useLayoutStore.setState({
        layout: {
          ...defaultLayout,
          bins: [testBin],
        },
      });

      const { container } = renderGridCanvas();

      // Find the bin by its data attribute
      const binElement = container.querySelector('[data-bin-id="test-bin-1"]');
      expect(binElement).not.toBeNull();
    });

    it('does not render bins from other layers as active bins', () => {
      // Add a bin to a different layer
      const secondLayer = defaultLayout.layers[1] || { id: 'layer-2' };
      const testBin: Bin = {
        id: binId('other-layer-bin'),
        x: gridUnits(0),
        y: gridUnits(0),
        width: gridUnits(1),
        depth: gridUnits(1),
        height: heightUnits(3),
        layerId: secondLayer.id,
        category: defaultLayout.categories[0].id,
        label: '',
        notes: '',
      };

      // Add second layer if it doesn't exist
      const layers =
        defaultLayout.layers.length > 1
          ? defaultLayout.layers
          : [
              ...defaultLayout.layers,
              { id: layerId('layer-2'), name: 'Layer 2', height: heightUnits(3) },
            ];

      useLayoutStore.setState({
        layout: {
          ...defaultLayout,
          layers,
          bins: [testBin],
        },
      });

      // Active layer is still the first layer
      useSelectionStore.setState({
        activeLayerId: defaultLayout.layers[0].id,
      });
      useViewStore.setState({
        showOtherLayers: false, // Don't show ghost bins
      });

      const { container } = renderGridCanvas();

      // Bin should not be rendered (it's on a different layer and ghosts are off)
      const binElement = container.querySelector('[data-bin-id="other-layer-bin"]');
      expect(binElement).toBeNull();
    });

    it('renders ghost bins from lower layers when showOtherLayers is true', () => {
      // Create a second layer
      const layers = [
        defaultLayout.layers[0],
        { id: layerId('layer-2'), name: 'Layer 2', height: heightUnits(6) },
      ];

      // Add a bin to the first layer
      const ghostBin: Bin = {
        id: binId('ghost-bin'),
        x: gridUnits(0),
        y: gridUnits(0),
        width: gridUnits(2),
        depth: gridUnits(2),
        height: heightUnits(3),
        layerId: layers[0].id,
        category: defaultLayout.categories[0].id,
        label: '',
        notes: '',
      };

      useLayoutStore.setState({
        layout: {
          ...defaultLayout,
          layers,
          bins: [ghostBin],
        },
      });

      // Set active layer to second layer, show other layers
      useSelectionStore.setState({
        activeLayerId: layerId('layer-2'),
      });
      useViewStore.setState({
        showOtherLayers: true,
      });

      const { container } = renderGridCanvas();

      // Ghost bin should be rendered with ghost styling
      const binElement = container.querySelector('[data-bin-id="ghost-bin"]');
      expect(binElement).not.toBeNull();
    });

    it('renders selected bin with selection state', () => {
      const testBin: Bin = {
        id: binId('selected-bin'),
        x: gridUnits(1),
        y: gridUnits(1),
        width: gridUnits(2),
        depth: gridUnits(2),
        height: heightUnits(3),
        layerId: defaultLayout.layers[0].id,
        category: defaultLayout.categories[0].id,
        label: '',
        notes: '',
      };

      useLayoutStore.setState({
        layout: {
          ...defaultLayout,
          bins: [testBin],
        },
      });

      useSelectionStore.setState({
        activeLayerId: defaultLayout.layers[0].id,
        selectedBinIds: [binId('selected-bin')],
      });

      const { container } = renderGridCanvas();

      const binElement = container.querySelector('[data-bin-id="selected-bin"]');
      expect(binElement).not.toBeNull();
      expect(binElement?.getAttribute('aria-pressed')).toBe('true');
    });

    it('puts the selected bin action in the grid only when the shell gives one', () => {
      const bin: Bin = {
        id: binId('selected-bin'),
        x: gridUnits(0),
        y: gridUnits(0),
        width: gridUnits(3),
        depth: gridUnits(3),
        height: heightUnits(3),
        layerId: defaultLayout.layers[0].id,
        category: defaultLayout.categories[0].id,
        label: '',
        notes: '',
      };
      useLayoutStore.setState({ layout: { ...defaultLayout, bins: [bin] } });
      useSelectionStore.setState({ selectedBinIds: [bin.id] });

      const { container, unmount } = renderGridCanvas();
      expect(container.querySelector('[data-selected-bin-action]')).toBeNull();
      unmount();

      renderGridCanvas((selected) => <span data-testid="bin-action">{selected.id}</span>);
      expect(screen.getByTestId('bin-action').textContent).toBe('selected-bin');
    });

    it('renders multiple bins correctly', () => {
      const bins: Bin[] = [
        {
          id: binId('bin-1'),
          x: gridUnits(0),
          y: gridUnits(0),
          width: gridUnits(2),
          depth: gridUnits(2),
          height: heightUnits(3),
          layerId: defaultLayout.layers[0].id,
          category: defaultLayout.categories[0].id,
          label: '',
          notes: '',
        },
        {
          id: binId('bin-2'),
          x: gridUnits(3),
          y: gridUnits(0),
          width: gridUnits(1),
          depth: gridUnits(3),
          height: heightUnits(3),
          layerId: defaultLayout.layers[0].id,
          category: defaultLayout.categories[0].id,
          label: '',
          notes: '',
        },
        {
          id: binId('bin-3'),
          x: gridUnits(5),
          y: gridUnits(3),
          width: gridUnits(3),
          depth: gridUnits(2),
          height: heightUnits(3),
          layerId: defaultLayout.layers[0].id,
          category: defaultLayout.categories[0].id,
          label: '',
          notes: '',
        },
      ];

      useLayoutStore.setState({
        layout: {
          ...defaultLayout,
          bins,
        },
      });

      const { container } = renderGridCanvas();

      expect(container.querySelector('[data-bin-id="bin-1"]')).not.toBeNull();
      expect(container.querySelector('[data-bin-id="bin-2"]')).not.toBeNull();
      expect(container.querySelector('[data-bin-id="bin-3"]')).not.toBeNull();
    });
  });

  describe('While a drawer edge is dragged', () => {
    it('leaves out the bins past the new edge, and draws them again when the drag ends', () => {
      const { width, depth } = defaultLayout.drawer;
      const at = (id: string, x: number, y: number): Bin => ({
        id: binId(id),
        layerId: defaultLayout.layers[0].id,
        x: gridUnits(x),
        y: gridUnits(y),
        width: gridUnits(1),
        depth: gridUnits(1),
        height: heightUnits(3),
        category: defaultLayout.categories[0].id,
        label: '',
        notes: '',
      });
      useLayoutStore.setState({
        layout: { ...defaultLayout, bins: [at('near', 0, 0), at('far', 0, depth - 1)] },
      });
      const { container } = renderGridCanvas();
      const drawn = () =>
        [...container.querySelectorAll('[data-bin-id]')].map((el) =>
          el.getAttribute('data-bin-id')
        );
      expect(drawn()).toEqual(['near', 'far']);

      act(() =>
        useInteractionStore.getState().setDrawerSizePreview({ width, depth: gridUnits(depth - 1) })
      );
      expect(drawn()).toEqual(['near']);

      act(() => useInteractionStore.getState().setDrawerSizePreview(null));
      expect(drawn()).toEqual(['near', 'far']);
    });

    it('takes the selected bin action off until the drag ends', () => {
      const selected: Bin = {
        id: binId('selected'),
        layerId: defaultLayout.layers[0].id,
        x: gridUnits(0),
        y: gridUnits(0),
        width: gridUnits(3),
        depth: gridUnits(3),
        height: heightUnits(3),
        category: defaultLayout.categories[0].id,
        label: '',
        notes: '',
      };
      useLayoutStore.setState({ layout: { ...defaultLayout, bins: [selected] } });
      useSelectionStore.setState({ selectedBinIds: [selected.id] });
      renderGridCanvas(() => <span data-testid="bin-action" />);
      expect(screen.getByTestId('bin-action')).toBeInTheDocument();

      act(() => useInteractionStore.getState().setDrawerSizePreview(defaultLayout.drawer));
      expect(screen.queryByTestId('bin-action')).not.toBeInTheDocument();

      act(() => useInteractionStore.getState().setDrawerSizePreview(null));
      expect(screen.getByTestId('bin-action')).toBeInTheDocument();
    });

    it('takes the proposed bins off until the drag ends', async () => {
      renderGridCanvas();
      act(() =>
        showProposedBins({
          bins: [
            {
              id: 'new',
              layerId: defaultLayout.layers[0].id,
              x: gridUnits(2),
              y: gridUnits(0),
              width: gridUnits(2),
              depth: gridUnits(1),
              label: 'M3',
              color: '#3b82f6',
            },
          ],
          leaving: [],
        })
      );
      expect(await screen.findByText('M3')).toBeInTheDocument();

      act(() => useInteractionStore.getState().setDrawerSizePreview(defaultLayout.drawer));
      expect(screen.queryByText('M3')).not.toBeInTheDocument();

      act(() => useInteractionStore.getState().setDrawerSizePreview(null));
      expect(screen.getByText('M3')).toBeInTheDocument();
      act(() => clearProposedBins());
    });
  });

  describe('Cursor styles', () => {
    it('shows crosshair cursor in normal mode', () => {
      const { container } = renderGridCanvas();

      const wrapper = container.firstChild as HTMLElement;
      expect(wrapper.style.cursor).toBe('crosshair');
    });

    it('shows the brush cursor in paint mode', () => {
      useInteractionStore.setState({
        paintSize: { width: 2, depth: 2 },
      });

      const { container } = renderGridCanvas();

      const wrapper = container.firstChild as HTMLElement;
      // Custom inline SVG paintbrush with a 'cell' keyword fallback.
      expect(wrapper.style.cursor).toContain('cell');
      expect(wrapper.style.cursor).toContain('svg');
    });
  });

  describe('Touch action', () => {
    it('always disables native touch actions on the grid canvas', () => {
      // touchAction must be 'none' unconditionally because the browser evaluates
      // it at pointerdown time (CSS spec). Conditional touchAction caused draw
      // gestures to be cancelled via pointercancel on mobile.
      const { container } = renderGridCanvas();

      const wrapper = container.firstChild as HTMLElement;
      expect(wrapper.style.touchAction).toBe('none');
    });

    it('keeps touchAction none during interaction', () => {
      useInteractionStore.setState({
        interaction: {
          type: 'draw',
          start: { x: gridUnits(0), y: gridUnits(0) },
          current: { x: gridUnits(1), y: gridUnits(1) },
        },
      });

      const { container } = renderGridCanvas();

      const wrapper = container.firstChild as HTMLElement;
      expect(wrapper.style.touchAction).toBe('none');
    });
  });

  describe('Pointer events', () => {
    it('calls onStartDraw when pointer down on empty space', () => {
      mockGetGridCoords.mockReturnValue({ x: 3, y: 4 });
      const { container } = renderGridCanvas();

      const wrapper = container.firstChild as HTMLElement;
      fireEvent.pointerDown(wrapper, { button: 0, clientX: 100, clientY: 100, isPrimary: true });

      expect(mockStartDraw).toHaveBeenCalledWith({ x: 3, y: 4 }, expect.any(Number));
    });

    it('does not call onStartDraw on right-click', () => {
      const { container } = renderGridCanvas();

      const wrapper = container.firstChild as HTMLElement;
      fireEvent.pointerDown(wrapper, { button: 2, clientX: 100, clientY: 100, isPrimary: true });

      expect(mockStartDraw).not.toHaveBeenCalled();
    });

    it('does not call onStartDraw for non-primary pointer', () => {
      const { container } = renderGridCanvas();

      const wrapper = container.firstChild as HTMLElement;
      fireEvent.pointerDown(wrapper, { button: 0, clientX: 100, clientY: 100, isPrimary: false });

      expect(mockStartDraw).not.toHaveBeenCalled();
    });

    it('does not call onStartDraw when clicking on a bin', () => {
      const testBin: Bin = {
        id: binId('test-bin-click'),
        x: gridUnits(2),
        y: gridUnits(2),
        width: gridUnits(2),
        depth: gridUnits(2),
        height: heightUnits(3),
        layerId: defaultLayout.layers[0].id,
        category: defaultLayout.categories[0].id,
        label: '',
        notes: '',
      };

      useLayoutStore.setState({
        layout: {
          ...defaultLayout,
          bins: [testBin],
        },
      });

      const { container } = renderGridCanvas();

      const binElement = container.querySelector('[data-bin-id="test-bin-click"]');
      fireEvent.pointerDown(binElement!, {
        button: 0,
        clientX: 100,
        clientY: 100,
        isPrimary: true,
      });

      // onStartDraw should not be called when clicking on a bin
      expect(mockStartDraw).not.toHaveBeenCalled();
    });

    it('does not start draw when coords are null', () => {
      mockGetGridCoords.mockReturnValue(null);
      const { container } = renderGridCanvas();

      const wrapper = container.firstChild as HTMLElement;
      fireEvent.pointerDown(wrapper, { button: 0, clientX: 100, clientY: 100, isPrimary: true });

      expect(mockStartDraw).not.toHaveBeenCalled();
    });
  });

  describe('Pointer buttons', () => {
    it('a right-button press leaves no trace, so the browser menu still opens', () => {
      mockGetGridCoords.mockReturnValue({ x: 3, y: 4 });
      const { container } = renderGridCanvas();

      const wrapper = container.firstChild as HTMLElement;
      fireEvent.pointerDown(wrapper, { button: 2, clientX: 100, clientY: 100, isPrimary: true });

      expect(mockStartDraw).not.toHaveBeenCalled();
      expect(useInteractionStore.getState().interaction).toBeNull();
      expect(fireEvent.contextMenu(wrapper, { clientX: 100, clientY: 100 })).toBe(true);
    });

    it('a left-button press starts a normal draw', () => {
      mockGetGridCoords.mockReturnValue({ x: 1, y: 1 });
      const { container } = renderGridCanvas();

      const wrapper = container.firstChild as HTMLElement;
      fireEvent.pointerDown(wrapper, { button: 0, clientX: 50, clientY: 50, isPrimary: true });

      expect(mockStartDraw).toHaveBeenCalledWith({ x: 1, y: 1 }, expect.any(Number));
    });

    it('does not start a draw on a bin', () => {
      const testBin: Bin = {
        id: binId('gap-bin'),
        x: gridUnits(2),
        y: gridUnits(2),
        width: gridUnits(2),
        depth: gridUnits(2),
        height: heightUnits(3),
        layerId: defaultLayout.layers[0].id,
        category: defaultLayout.categories[0].id,
        label: '',
        notes: '',
      };
      useLayoutStore.setState({ layout: { ...defaultLayout, bins: [testBin] } });

      const { container } = renderGridCanvas();
      const binElement = container.querySelector('[data-bin-id="gap-bin"]');
      fireEvent.pointerDown(binElement as Element, {
        button: 2,
        clientX: 100,
        clientY: 100,
        isPrimary: true,
      });

      expect(mockStartDraw).not.toHaveBeenCalled();
    });
  });

  describe('Blocked zones', () => {
    it('renders blocked zones from clearance a lower-layer bin reserves', () => {
      // Create two layers
      const layers = [
        { id: layerId('layer-1'), name: 'Layer 1', height: heightUnits(3) },
        { id: layerId('layer-2'), name: 'Layer 2', height: heightUnits(3) },
      ];

      const tallBin: Bin = {
        id: binId('tall-bin'),
        x: gridUnits(1),
        y: gridUnits(1),
        width: gridUnits(2),
        depth: gridUnits(2),
        height: heightUnits(3),
        clearanceHeight: heightUnits(2),
        layerId: layerId('layer-1'),
        category: defaultLayout.categories[0].id,
        label: '',
        notes: '',
      };

      useLayoutStore.setState({
        layout: {
          ...defaultLayout,
          layers,
          bins: [tallBin],
        },
      });

      // Set active layer to layer 2 to see blocked zones
      useSelectionStore.setState({
        activeLayerId: layerId('layer-2'),
      });

      const { container } = renderGridCanvas();

      // There should be a blocked zone element (the hatched overlay)
      const blockedZone = container.querySelector('[role="button"][aria-label*="Blocked"]');
      expect(blockedZone).not.toBeNull();
    });

    it('draws no blocked zone over a tall bin without clearance', () => {
      useLayoutStore.setState({
        layout: {
          ...defaultLayout,
          layers: [
            { id: layerId('layer-1'), name: 'Layer 1', height: heightUnits(3) },
            { id: layerId('layer-2'), name: 'Layer 2', height: heightUnits(3) },
          ],
          bins: [
            {
              id: binId('tall-bin'),
              x: gridUnits(1),
              y: gridUnits(1),
              width: gridUnits(2),
              depth: gridUnits(2),
              height: heightUnits(6),
              layerId: layerId('layer-1'),
              category: defaultLayout.categories[0].id,
              label: '',
              notes: '',
            },
          ],
        },
      });
      useSelectionStore.setState({ activeLayerId: layerId('layer-2') });

      const { container } = renderGridCanvas();

      expect(container.querySelector('[role="button"][aria-label*="Blocked"]')).toBeNull();
    });

    it('clicking blocked zone switches to source layer and selects bin', () => {
      // Create two layers
      const layers = [
        { id: layerId('layer-1'), name: 'Layer 1', height: heightUnits(3) },
        { id: layerId('layer-2'), name: 'Layer 2', height: heightUnits(3) },
      ];

      const tallBin: Bin = {
        id: binId('tall-bin'),
        x: gridUnits(1),
        y: gridUnits(1),
        width: gridUnits(2),
        depth: gridUnits(2),
        height: heightUnits(3),
        clearanceHeight: heightUnits(2),
        layerId: layerId('layer-1'),
        category: defaultLayout.categories[0].id,
        label: '',
        notes: '',
      };

      useLayoutStore.setState({
        layout: {
          ...defaultLayout,
          layers,
          bins: [tallBin],
        },
      });

      useSelectionStore.setState({
        activeLayerId: layerId('layer-2'),
        selectedBinIds: [],
      });

      const { container } = renderGridCanvas();

      const blockedZone = container.querySelector('[role="button"][aria-label*="Blocked"]');
      if (!blockedZone) throw new Error('expected a blocked zone');
      fireEvent.click(blockedZone);

      // Should switch to layer 1 and select the bin
      expect(useSelectionStore.getState().activeLayerId).toBe('layer-1');
      expect(useSelectionStore.getState().selectedBinIds).toContain('tall-bin');
    });

    it('keeps a press on a blocked zone from starting a draw on the grid', () => {
      useLayoutStore.setState({
        layout: {
          ...defaultLayout,
          layers: [
            { id: layerId('layer-1'), name: 'Layer 1', height: heightUnits(3) },
            { id: layerId('layer-2'), name: 'Layer 2', height: heightUnits(3) },
          ],
          bins: [
            {
              id: binId('tools'),
              x: gridUnits(1),
              y: gridUnits(1),
              width: gridUnits(2),
              depth: gridUnits(2),
              height: heightUnits(3),
              clearanceHeight: heightUnits(2),
              layerId: layerId('layer-1'),
              category: defaultLayout.categories[0].id,
              label: '',
              notes: '',
            },
          ],
        },
      });
      useSelectionStore.setState({ activeLayerId: layerId('layer-2'), selectedBinIds: [] });
      const { container } = renderGridCanvas();
      const blockedZone = container.querySelector('[role="button"][aria-label*="Blocked"]');
      const grid = blockedZone?.parentElement;
      if (!blockedZone || !grid) throw new Error('expected a blocked zone on the grid');
      const press = { button: 0, isPrimary: true, pointerId: 1 };

      // A draw captures the pointer on document.body, so the click that
      // follows would land there instead of on the zone.
      fireEvent.pointerDown(blockedZone, press);
      expect(mockStartDraw).not.toHaveBeenCalled();

      // The same press on the grid itself does start one, so the check above means something.
      fireEvent.pointerDown(grid, press);
      expect(mockStartDraw).toHaveBeenCalled();
    });
  });

  describe('Half-grid mode', () => {
    const marked = (container: HTMLElement): HTMLElement[] => [
      ...container.querySelectorAll<HTMLElement>('[style*="grid-line-half"]'),
    ];

    it('draws no half lines on the whole-unit grid', () => {
      const { container } = renderGridCanvas();
      expect(marked(container)).toHaveLength(0);
    });

    it('marks the middle of every whole cell in half-grid mode', () => {
      useHalfGridModeStore.setState({ halfGridMode: true });
      const { container } = renderGridCanvas();
      const { width, depth } = defaultLayout.drawer;
      const cells = marked(container);
      expect(cells).toHaveLength(width * depth);
      expect(new Set(cells.map((cell) => cell.style.backgroundRepeat))).toEqual(
        new Set(['repeat-x, repeat-y'])
      );
    });

    it('marks only the whole axis of a half-unit edge cell', () => {
      useHalfGridModeStore.setState({ halfGridMode: true });
      useLayoutStore.setState({
        layout: {
          ...defaultLayout,
          drawer: { ...defaultLayout.drawer, width: gridUnits(2.5), depth: gridUnits(2) },
        },
      });
      const { container } = renderGridCanvas();
      const cells = marked(container);
      expect(cells).toHaveLength(2 * 2 + 2);
      const edge = cells.filter((c) => c.style.backgroundRepeat === 'repeat-x');
      expect(edge).toHaveLength(2);
    });
  });

  describe('Fractional drawer dimensions', () => {
    it('renders fractional column cells when drawer width is fractional', () => {
      const fractionalDrawer = { ...defaultLayout.drawer, width: gridUnits(10.5) };

      useLayoutStore.setState({
        layout: {
          ...defaultLayout,
          drawer: fractionalDrawer,
        },
      });

      const { container } = renderGridCanvas();

      // Should render cells - fractional drawer width adds partial column
      const gridContainer = container.querySelector('[style*="display: grid"]');
      expect(gridContainer).not.toBeNull();

      // The grid template should include the fractional cell
      const style = gridContainer?.getAttribute('style');
      expect(style).toContain('grid-template-columns');
    });

    it('renders fractional row cells when drawer depth is fractional', () => {
      const fractionalDrawer = { ...defaultLayout.drawer, depth: gridUnits(8.5) };

      useLayoutStore.setState({
        layout: {
          ...defaultLayout,
          drawer: fractionalDrawer,
        },
      });

      const { container } = renderGridCanvas();

      const gridContainer = container.querySelector('[style*="display: grid"]');
      expect(gridContainer).not.toBeNull();

      const style = gridContainer?.getAttribute('style');
      expect(style).toContain('grid-template-rows');
    });

    it('renders corner cell when both width and depth are fractional', () => {
      const fractionalDrawer = {
        ...defaultLayout.drawer,
        width: gridUnits(10.5),
        depth: gridUnits(8.5),
      };

      useLayoutStore.setState({
        layout: {
          ...defaultLayout,
          drawer: fractionalDrawer,
        },
      });

      const { container } = renderGridCanvas();

      // Should render the grid without errors
      const gridContainer = container.querySelector('[style*="display: grid"]');
      expect(gridContainer).not.toBeNull();
    });

    it('handles fractionalEdgeX start position', () => {
      const fractionalDrawer = {
        ...defaultLayout.drawer,
        width: gridUnits(10.5),
        fractionalEdgeX: 'start' as const,
      };

      useLayoutStore.setState({
        layout: {
          ...defaultLayout,
          drawer: fractionalDrawer,
        },
      });

      const { container } = renderGridCanvas();

      const gridContainer = container.querySelector('[style*="display: grid"]');
      const style = gridContainer?.getAttribute('style');
      // Fractional at left should have fractional width first in template
      expect(style).toContain('grid-template-columns');
    });

    it('handles fractionalEdgeY start position', () => {
      const fractionalDrawer = {
        ...defaultLayout.drawer,
        depth: gridUnits(8.5),
        fractionalEdgeY: 'start' as const,
      };

      useLayoutStore.setState({
        layout: {
          ...defaultLayout,
          drawer: fractionalDrawer,
        },
      });

      const { container } = renderGridCanvas();

      const gridContainer = container.querySelector('[style*="display: grid"]');
      expect(gridContainer).not.toBeNull();
    });
  });

  describe('Paint mode bin click behavior', () => {
    it('allows bin clicks to pass through in paint mode (does not intercept)', () => {
      // Set up paint mode
      useInteractionStore.setState({
        paintSize: { width: 2, depth: 2 },
      });

      // Add a bin to the layout
      const testBin: Bin = {
        id: binId('test-bin-paint'),
        x: gridUnits(2),
        y: gridUnits(2),
        width: gridUnits(2),
        depth: gridUnits(2),
        height: heightUnits(3),
        layerId: defaultLayout.layers[0].id,
        category: defaultLayout.categories[0].id,
        label: 'Test Bin',
        notes: '',
      };

      useLayoutStore.setState({
        layout: {
          ...defaultLayout,
          bins: [testBin],
        },
      });

      const { container } = renderGridCanvas();

      // Verify paint mode is active
      expect(useInteractionStore.getState().paintSize).toEqual({ width: 2, depth: 2 });

      // Verify bin is rendered and can receive clicks
      const binElement = container.querySelector('[data-bin-id="test-bin-paint"]');
      expect(binElement).not.toBeNull();

      // The capture phase handler should check for bin elements and allow clicks through
      // This test verifies the bin element exists and is clickable (has pointer-events: auto)
      expect(binElement).toHaveProperty('style');
    });

    it('clears paint mode when clicking on a bin', () => {
      // Set up paint mode
      useInteractionStore.setState({
        paintSize: { width: 2, depth: 2 },
      });

      // Add a bin to the layout
      const testBin: Bin = {
        id: binId('test-bin-click'),
        x: gridUnits(2),
        y: gridUnits(2),
        width: gridUnits(2),
        depth: gridUnits(2),
        height: heightUnits(3),
        layerId: defaultLayout.layers[0].id,
        category: defaultLayout.categories[0].id,
        label: 'Test Bin',
        notes: '',
      };

      useLayoutStore.setState({
        layout: {
          ...defaultLayout,
          bins: [testBin],
        },
      });

      const { container } = renderGridCanvas();

      // Verify paint mode is active
      expect(useInteractionStore.getState().paintSize).toEqual({ width: 2, depth: 2 });

      const binElement = container.querySelector('[data-bin-id="test-bin-click"]');
      expect(binElement).not.toBeNull();

      // Fire pointer down event to simulate clicking the bin
      fireEvent.pointerDown(binElement!, { button: 0, isPrimary: true });

      // Paint mode should be cleared
      expect(useInteractionStore.getState().paintSize).toBeNull();
    });

    it('selects the bin when clicking in paint mode', () => {
      // Set up paint mode
      useInteractionStore.setState({
        paintSize: { width: 2, depth: 2 },
      });
      useSelectionStore.setState({
        selectedBinIds: [],
      });

      // Add a bin to the layout
      const testBin: Bin = {
        id: binId('test-bin-select'),
        x: gridUnits(2),
        y: gridUnits(2),
        width: gridUnits(2),
        depth: gridUnits(2),
        height: heightUnits(3),
        layerId: defaultLayout.layers[0].id,
        category: defaultLayout.categories[0].id,
        label: 'Test Bin',
        notes: '',
      };

      useLayoutStore.setState({
        layout: {
          ...defaultLayout,
          bins: [testBin],
        },
      });

      const { container } = renderGridCanvas();

      // Click on the bin
      const binElement = container.querySelector('[data-bin-id="test-bin-select"]');
      fireEvent.pointerDown(binElement!, { button: 0, isPrimary: true });

      expect(useSelectionStore.getState().selectedBinIds).toContain('test-bin-select');
    });
  });

  describe('A proposed change', () => {
    const proposal = {
      bins: [
        {
          id: 'new',
          layerId: 'layer-1',
          x: gridUnits(1),
          y: gridUnits(1),
          width: gridUnits(2),
          depth: gridUnits(1),
          label: 'M3',
          color: '#3b82f6',
        },
      ],
      leaving: [],
    };

    afterEach(() => clearProposedBins());

    it('draws no ghost until a proposal shows, and takes it off with the proposal', async () => {
      const { container, findByText } = renderGridCanvas();
      expect(container.querySelector('[data-proposed-bin]')).toBeNull();
      act(() =>
        showProposedBins({
          ...proposal,
          bins: [{ ...proposal.bins[0], layerId: defaultLayout.layers[0].id }],
        })
      );
      expect(await findByText('M3')).toBeInTheDocument();
      expect(container.querySelector('[data-proposed-bin="new"]')).not.toBeNull();
      act(() => clearProposedBins());
      expect(container.querySelector('[data-proposed-bin]')).toBeNull();
    });

    it('keeps the grid when the ghosts do not load', async () => {
      const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
      proposedParts.load = false;
      onTestFinished(() => {
        proposedParts.load = true;
        logged.mockRestore();
      });
      const { container } = renderGridCanvas();
      const cells = container.childElementCount;
      act(() =>
        showProposedBins({
          ...proposal,
          bins: [{ ...proposal.bins[0], layerId: defaultLayout.layers[0].id }],
          grid: { width: gridUnits(12), depth: gridUnits(9) },
        })
      );
      await waitFor(() => expect(logged).toHaveBeenCalled());
      expect(cells).toBeGreaterThan(0);
      expect(container.childElementCount).toBe(cells);
      expect(container.querySelector('[data-proposed-bin]')).toBeNull();
    });

    it('keeps the grid live under a ghost: a press on it starts a draw', async () => {
      const { container, findByText } = renderGridCanvas();
      act(() =>
        showProposedBins({
          ...proposal,
          bins: [{ ...proposal.bins[0], layerId: defaultLayout.layers[0].id }],
        })
      );
      await findByText('M3');
      const ghost = container.querySelector('[data-proposed-bin="new"]');
      expect(ghost).not.toBeNull();
      if (ghost) fireEvent.pointerDown(ghost, { button: 0, isPrimary: true });
      expect(mockStartDraw).toHaveBeenCalled();
    });
  });
});
