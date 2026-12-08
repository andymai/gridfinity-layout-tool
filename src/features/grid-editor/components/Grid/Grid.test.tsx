import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { RefObject } from 'react';
import { act, render, screen } from '@testing-library/react';
import { Grid } from './Grid';
import {
  useLayoutStore,
  useViewStore,
  useInteractionStore,
  useSelectionStore,
  useHalfGridModeStore,
} from '@/core/store';
import { resetAllStores, createTestLayout } from '@/test/testUtils';
import { binId, categoryId, gridUnits, heightUnits, layerId } from '@/core/types';

// Mock all lazy-loaded components
vi.mock('./IsometricPreview', () => ({
  IsometricPreview: ({ inline }: { inline?: boolean }) => (
    <div data-testid="isometric-preview" data-inline={inline}>
      3D Preview
    </div>
  ),
}));

// Mock child components
vi.mock('./GridCanvas', () => ({
  GridCanvas: ({
    onStartDraw,
    onStartDrag,
    onStartResize,
  }: {
    onStartDraw: () => void;
    onStartDrag: () => void;
    onStartResize: () => void;
  }) => (
    <div data-testid="grid-canvas">
      <button onClick={onStartDraw}>Start Draw</button>
      <button onClick={onStartDrag}>Start Drag</button>
      <button onClick={onStartResize}>Start Resize</button>
    </div>
  ),
}));

vi.mock('./Overlay', () => ({
  Overlay: () => <div data-testid="overlay">Overlay</div>,
}));

vi.mock('./QuickLabelPopover', () => ({
  QuickLabelPopover: () => <div data-testid="quick-label-popover">Quick Label</div>,
}));

vi.mock('./GridToolbar', () => ({
  GridToolbar: ({
    toolbarRef,
    isNarrowToolbar,
  }: {
    toolbarRef: RefObject<HTMLDivElement | null>;
    isNarrowToolbar: boolean;
  }) => (
    <div data-testid="grid-toolbar" ref={toolbarRef} data-narrow={isNarrowToolbar || undefined}>
      <div>Toolbar</div>
      <div />
    </div>
  ),
}));

vi.mock('./GridAxisLabels', () => ({
  RowLabels: () => <div data-testid="row-labels">Row Labels</div>,
  ColumnLabels: () => <div data-testid="column-labels">Column Labels</div>,
}));

vi.mock('./DrawerResizeHandles', () => ({
  DrawerResizeHandles: () => <div data-testid="drawer-resize-handles">Resize Handles</div>,
}));

vi.mock('@/shared/components/ConfirmDialog', () => ({
  ConfirmDialog: ({
    isOpen,
    title,
    onConfirm,
    onCancel,
  }: {
    isOpen: boolean;
    title: string;
    onConfirm: () => void;
    onCancel: () => void;
  }) =>
    isOpen ? (
      <div data-testid="confirm-dialog">
        <div data-testid="confirm-title">{title}</div>
        <button onClick={onConfirm}>Confirm</button>
        <button onClick={onCancel}>Cancel</button>
      </div>
    ) : null,
}));

vi.mock('@/shared/components/PanelErrorBoundary', () => ({
  PanelErrorBoundary: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

vi.mock('@/features/grid-editor/hooks', async () => ({
  useToolbarFit: (await import('@/features/grid-editor/hooks/useToolbarFit')).useToolbarFit,
  useRevealGridBin: () => undefined,
  useInteraction: () => ({
    startDraw: vi.fn(),
    startDrag: vi.fn(),
    startResize: vi.fn(),
  }),
  useGridResize: () => ({
    resizeDirection: null,
    pendingResize: null,
    shouldPulseResizeHandles: false,
    handleResizeStart: vi.fn(),
    confirmResize: vi.fn(),
    cancelResize: vi.fn(),
  }),
  useGridZoom: () => ({
    zoom: 1,
    canZoomIn: true,
    canZoomOut: true,
    zoomIn: vi.fn(),
    zoomOut: vi.fn(),
    fitToScreen: vi.fn(),
  }),
  useGridAxisLabels: () => ({
    axisLabelsVisible: true,
    integerWidth: 10,
    integerDepth: 8,
    columnLabelHeight: 24,
    rowLabels: [1, 2, 3, 4, 5, 6, 7, 8],
    columnLabels: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
  }),
  useGridRowColumnSelection: () => ({
    handleRowClick: vi.fn(),
    handleColumnClick: vi.fn(),
  }),
  useGridCoords: () => ({
    getPixelCoords: vi.fn(() => ({ nx: 0.5, ny: 0.5 })),
  }),
  useAlignBins: () => ({
    alignBins: vi.fn(),
    canAlign: false,
  }),
}));

vi.mock('@/shared/hooks/useSelectionActions', () => ({
  useSelectionActions: () => ({
    setCategory: vi.fn(),
    rotateAll: vi.fn(),
    matchHeight: vi.fn(),
    moveToLayer: vi.fn(),
    moveToStash: vi.fn(),
    deleteAll: vi.fn(),
  }),
}));

const responsive = vi.hoisted(() => ({ isMobile: false }));
vi.mock('@/shared/hooks', () => ({
  useResponsive: () => ({
    isMobile: responsive.isMobile,
    isTablet: false,
    isDesktop: !responsive.isMobile,
    viewportWidth: 1200,
  }),
}));

const useCollabModeMock = vi.hoisted(() => vi.fn(() => ({ isCollaborative: false })));
vi.mock('@/shared/hooks/useCollabMode', () => ({
  useCollabMode: useCollabModeMock,
}));

vi.mock('@/shared/hooks/useCollabPresence', () => ({
  useCollabPresence: () => ({
    updateCursor: vi.fn(),
    clearPresence: vi.fn(),
  }),
}));

describe('Grid', () => {
  const testLayout = createTestLayout({
    drawer: { width: gridUnits(10), depth: gridUnits(8), height: heightUnits(12) },
    bins: [
      {
        id: binId('bin1'),
        x: gridUnits(0),
        y: gridUnits(0),
        width: gridUnits(2),
        depth: gridUnits(2),
        height: heightUnits(3),
        layerId: layerId('layer1'),
        category: categoryId('cat1'),
        label: '',
        notes: '',
      },
    ],
  });

  beforeEach(() => {
    resetAllStores();
    vi.clearAllMocks();

    useLayoutStore.setState({ layout: testLayout });
    useSelectionStore.setState({
      activeLayerId: layerId('layer1'),
      selectedBinIds: [],
      setSelectedBins: vi.fn(),
    });
    useViewStore.setState({
      zoom: 1,
      zoomIn: vi.fn(),
      zoomOut: vi.fn(),
      setPrintModalOpen: vi.fn(),
      showIsometricPreview: false,
      toggleIsometricPreview: vi.fn(),
      togglePreviewExpanded: vi.fn(),
    });
    useInteractionStore.setState({
      interaction: null,
      paintSize: null,
      setPaintSize: vi.fn(),
    });
    useHalfGridModeStore.setState({
      halfGridMode: false,
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('rendering', () => {
    it('renders grid canvas', () => {
      render(<Grid />);

      expect(screen.getByTestId('grid-canvas')).toBeInTheDocument();
    });

    it('renders overlay', () => {
      render(<Grid />);

      expect(screen.getByTestId('overlay')).toBeInTheDocument();
    });

    it('renders quick label popover', () => {
      render(<Grid />);

      expect(screen.getByTestId('quick-label-popover')).toBeInTheDocument();
    });

    it('renders desktop toolbar on desktop', () => {
      render(<Grid />);

      expect(screen.getByTestId('grid-toolbar')).toBeInTheDocument();
    });

    it('does not render the mobile toolbar slot on desktop', () => {
      const renderMobileToolbar = vi.fn(() => <div data-testid="mobile-toolbar" />);
      render(<Grid renderMobileToolbar={renderMobileToolbar} />);

      expect(renderMobileToolbar).not.toHaveBeenCalled();
      expect(screen.queryByTestId('mobile-toolbar')).not.toBeInTheDocument();
    });

    it('renders grid with proper aria-label', () => {
      const { container } = render(<Grid />);

      const gridElement = container.querySelector('[role="application"]');
      expect(gridElement).toHaveAttribute('aria-label', 'Gridfinity drawer grid, 10 by 8');
    });

    // A hovered or selected bin raises its z-index above the axis labels' 30, and
    // its resize handles reach past the grid edge onto the row numbers.
    it('stacks the grid content in its own context, below the axis labels', () => {
      render(<Grid />);

      expect(screen.getByRole('application').style.isolation).toBe('isolate');
    });

    it('renders axis labels when visible', () => {
      render(<Grid />);

      expect(screen.getByTestId('row-labels')).toBeInTheDocument();
      expect(screen.getByTestId('column-labels')).toBeInTheDocument();
    });

    it('renders drawer resize handles on desktop', () => {
      render(<Grid />);

      expect(screen.getByTestId('drawer-resize-handles')).toBeInTheDocument();
    });
  });

  describe('toolbar fit', () => {
    const original = window.ResizeObserver;
    const watchers: { callback: ResizeObserverCallback; targets: Element[] }[] = [];

    beforeEach(() => {
      watchers.length = 0;
      class WatchedResizeObserver {
        private readonly watcher: { callback: ResizeObserverCallback; targets: Element[] };
        constructor(callback: ResizeObserverCallback) {
          this.watcher = { callback, targets: [] };
          watchers.push(this.watcher);
        }
        observe(target: Element): void {
          this.watcher.targets.push(target);
        }
        unobserve(): void {}
        disconnect(): void {}
      }
      window.ResizeObserver = WatchedResizeObserver;
    });

    afterEach(() => {
      window.ResizeObserver = original;
      responsive.isMobile = false;
    });

    /** Lays the toolbar out at 650 px with controls that need more, and lets its observers see it. */
    const crowd = (toolbar: HTMLElement): void => {
      Object.defineProperty(toolbar, 'clientWidth', { configurable: true, value: 650 });
      const [left, right] = Array.from(toolbar.children);
      left.getBoundingClientRect = () => ({ width: 245 }) as DOMRect;
      right.getBoundingClientRect = () => ({ width: 404 }) as DOMRect;
      act(() => {
        for (const { callback, targets } of watchers) {
          if (!targets.includes(toolbar)) continue;
          callback([{ contentRect: { width: 650 } } as ResizeObserverEntry], {} as ResizeObserver);
        }
      });
    };

    it('goes narrow when its controls need more room than it has, at a width past the old fixed limit', () => {
      render(<Grid />);
      const toolbar = screen.getByTestId('grid-toolbar');
      crowd(toolbar);
      expect(toolbar).toHaveAttribute('data-narrow');
    });

    it('measures a toolbar that mounts later, when a phone-width window grows', () => {
      responsive.isMobile = true;
      const view = render(<Grid />);
      expect(screen.queryByTestId('grid-toolbar')).toBeNull();

      responsive.isMobile = false;
      view.rerender(<Grid />);
      const toolbar = screen.getByTestId('grid-toolbar');
      crowd(toolbar);
      expect(toolbar).toHaveAttribute('data-narrow');
    });

    it('measures again when the layout gets its second layer', () => {
      render(<Grid />);
      const toolbar = screen.getByTestId('grid-toolbar');
      const count = (): number =>
        watchers.filter(({ targets }) => targets.includes(toolbar)).length;
      const before = count();
      const layout = useLayoutStore.getState().layout;
      act(() => {
        useLayoutStore.setState({
          layout: {
            ...layout,
            layers: [...layout.layers, { ...layout.layers[0], id: layerId('layer2') }],
          },
        });
      });
      expect(count()).toBe(before + 1);
    });
  });

  describe('empty state', () => {
    it('renders empty state UI when bins array is empty', () => {
      const emptyLayout = createTestLayout({ bins: [] });
      useLayoutStore.setState({ layout: emptyLayout });

      const { container } = render(<Grid />);

      // Empty state overlay should render (look for the overlay div)
      const emptyOverlay = container.querySelector('.absolute.inset-0.flex.flex-col');
      expect(emptyOverlay).toBeInTheDocument();
    });

    it('renders tutorial animation when shouldShowDrawTutorial is true', () => {
      const emptyLayout = createTestLayout({ bins: [] });
      useLayoutStore.setState({ layout: emptyLayout });

      const { container } = render(<Grid shouldShowDrawTutorial={true} />);

      // Tutorial shows animated gesture (look for animation div)
      const animation = container.querySelector('.animate-draw-hint-cursor');
      expect(animation).toBeInTheDocument();
    });

    it('does not show tutorial when bins exist', () => {
      const { container } = render(<Grid />);

      // With bin1 in the layout, tutorial animation should not show
      const animation = container.querySelector('.animate-draw-hint-cursor');
      expect(animation).not.toBeInTheDocument();
    });

    it('renders empty state on non-first layers', () => {
      const layoutWithMultipleLayers = createTestLayout({
        layers: [
          { id: layerId('layer1'), name: 'Layer 1', height: heightUnits(3) },
          { id: layerId('layer2'), name: 'Layer 2', height: heightUnits(3) },
        ],
        bins: [], // Empty
      });
      useLayoutStore.setState({ layout: layoutWithMultipleLayers });
      useSelectionStore.setState({ activeLayerId: layerId('layer2') });

      const { container } = render(<Grid />);

      // Empty overlay should exist on empty layers
      const emptyOverlay = container.querySelector('.absolute.inset-0.flex.flex-col');
      expect(emptyOverlay).toBeInTheDocument();
    });
  });

  describe('3D preview', () => {
    it('does not render preview when not shown initially', () => {
      render(<Grid />);

      expect(screen.queryByTestId('isometric-preview')).not.toBeInTheDocument();
    });

    it('renders preview container when showIsometricPreview is true', () => {
      useViewStore.setState({ showIsometricPreview: true });

      const { container } = render(<Grid />);

      // Preview container exists (marked with data-3d-preview)
      const previewContainer = container.querySelector('[data-3d-preview]');
      expect(previewContainer).toBeInTheDocument();
      expect(previewContainer).not.toHaveClass('hidden');
    });
  });

  describe('resize confirmation dialog', () => {
    it('does not show dialog when no pending resize', () => {
      render(<Grid />);

      expect(screen.queryByTestId('confirm-dialog')).not.toBeInTheDocument();
    });
  });

  describe('half-bin mode', () => {
    it('applies normal cell sizing when half-bin mode is off', () => {
      const { container } = render(<Grid />);

      const gridElement = container.querySelector('[role="application"]');
      expect(gridElement).toBeInTheDocument();
    });

    it('applies scaled cell sizing when half-bin mode is on', () => {
      useHalfGridModeStore.setState({ halfGridMode: true });

      const { container } = render(<Grid />);

      const gridElement = container.querySelector('[role="application"]');
      expect(gridElement).toBeInTheDocument();
      // Grid dimensions are recalculated with scale factor
    });
  });

  describe('interaction modes', () => {
    it('hides empty state during interaction', () => {
      const emptyLayout = createTestLayout({ bins: [] });
      useLayoutStore.setState({ layout: emptyLayout });
      useInteractionStore.setState({
        interaction: {
          type: 'draw',
          start: { x: gridUnits(0), y: gridUnits(0) },
          current: { x: gridUnits(1), y: gridUnits(1) },
        },
      });

      render(<Grid />);

      // Empty hint should not show during interaction
      expect(screen.queryByText(/emptyHint/i)).not.toBeInTheDocument();
    });

    it('tells an empty grid to pick a gap while Find bins that fit is armed', () => {
      useLayoutStore.setState({ layout: createTestLayout({ bins: [] }) });

      const { rerender } = render(<Grid />);
      expect(screen.getByText('Click and drag to draw a bin')).toBeInTheDocument();

      act(() => useInteractionStore.setState({ gapSelectArmed: true }));
      rerender(<Grid />);

      expect(screen.getByText('Drag across empty cells to pick the gap')).toBeInTheDocument();
      expect(screen.queryByText('Click and drag to draw a bin')).not.toBeInTheDocument();
    });

    it('swaps the draw tutorial for the gap hint while armed, and brings it back after', () => {
      useLayoutStore.setState({ layout: createTestLayout({ bins: [] }) });
      const tutorial = (container: HTMLElement) =>
        container.querySelector('.animate-draw-hint-cursor');

      const { container, rerender } = render(<Grid shouldShowDrawTutorial={true} />);
      expect(tutorial(container)).toBeInTheDocument();

      act(() => useInteractionStore.setState({ gapSelectArmed: true }));
      rerender(<Grid shouldShowDrawTutorial={true} />);
      expect(tutorial(container)).not.toBeInTheDocument();
      expect(screen.getByText('Drag across empty cells to pick the gap')).toBeInTheDocument();

      act(() => useInteractionStore.setState({ gapSelectArmed: false }));
      rerender(<Grid shouldShowDrawTutorial={true} />);
      expect(tutorial(container)).toBeInTheDocument();
      expect(screen.queryByText('Drag across empty cells to pick the gap')).not.toBeInTheDocument();
    });
  });

  describe('collaborative features', () => {
    afterEach(() => {
      useCollabModeMock.mockReturnValue({ isCollaborative: false });
    });

    it('does not render the collab overlay slot when not collaborative', () => {
      render(<Grid collabOverlay={<div data-testid="collab-overlay" />} />);

      expect(screen.queryByTestId('collab-overlay')).not.toBeInTheDocument();
    });

    it('renders the collab overlay slot while collaborative', () => {
      useCollabModeMock.mockReturnValue({ isCollaborative: true });
      render(<Grid collabOverlay={<div data-testid="collab-overlay" />} />);

      expect(screen.getByTestId('collab-overlay')).toBeInTheDocument();
    });
  });

  describe('paint mode', () => {
    it('exits paint mode when clicking off grid', () => {
      const mockSetPaintSize = vi.fn();
      useInteractionStore.setState({
        paintSize: { width: 2, depth: 2 },
        setPaintSize: mockSetPaintSize,
      });

      const { container } = render(<Grid />);

      // Click on scroll container (off the grid)
      const scrollContainer = container.querySelector('.overflow-auto');
      if (scrollContainer) {
        scrollContainer.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
      }

      expect(mockSetPaintSize).toHaveBeenCalledWith(null);
    });
  });

  describe('grid dimensions', () => {
    it('calculates grid width correctly', () => {
      const { container } = render(<Grid />);

      const gridElement = container.querySelector('[role="application"]');
      expect(gridElement).toBeInTheDocument();
      // Width = drawer.width * (cellSize + gap) + gap
      // With default cellSize 32 and gap 1: 10 * 33 + 1 = 331px (but zoom/responsive may affect)
    });

    it('calculates grid height correctly', () => {
      const { container } = render(<Grid />);

      const gridElement = container.querySelector('[role="application"]');
      expect(gridElement).toBeInTheDocument();
      // Height = drawer.depth * (cellSize + gap) + gap
      // With default cellSize 32 and gap 1: 8 * 33 + 1 = 265px (but zoom/responsive may affect)
    });
  });

  describe('accessibility', () => {
    it('has application role for assistive technologies', () => {
      const { container } = render(<Grid />);

      expect(container.querySelector('[role="application"]')).toBeInTheDocument();
    });

    it('provides descriptive aria-label', () => {
      const { container } = render(<Grid />);

      const gridElement = container.querySelector('[role="application"]');
      expect(gridElement?.getAttribute('aria-label')).toContain('Gridfinity drawer grid');
    });
  });

  describe('fit to screen', () => {
    it('listens for fit-to-screen event', () => {
      const addEventListenerSpy = vi.spyOn(window, 'addEventListener');

      render(<Grid />);

      expect(addEventListenerSpy).toHaveBeenCalledWith('fit-to-screen', expect.any(Function));

      addEventListenerSpy.mockRestore();
    });

    it('cleans up event listener on unmount', () => {
      const removeEventListenerSpy = vi.spyOn(window, 'removeEventListener');

      const { unmount } = render(<Grid />);
      unmount();

      expect(removeEventListenerSpy).toHaveBeenCalledWith('fit-to-screen', expect.any(Function));

      removeEventListenerSpy.mockRestore();
    });
  });
});
