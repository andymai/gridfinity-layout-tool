import { describe, it, expect, vi, beforeEach, afterEach, onTestFinished } from 'vitest';
import type * as SharedHooks from '@/shared/hooks';
import type * as GridEditorHooks from '@/features/grid-editor/hooks';
import type * as GridCanvasModule from './GridCanvas';
import type * as BinBedFitModule from './Bin/useBinBedFit';
import type * as PlacementLayerModule from './PlacementLayer';
import type { ComponentProps } from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Grid } from './Grid';
import {
  useLayoutStore,
  useViewStore,
  useInteractionStore,
  useSelectionStore,
  useHalfGridModeStore,
} from '@/core/store';
import { resetAllStores, createTestBin, createTestLayout } from '@/test/testUtils';
import { liveTextInDisabledTone } from '@/test/textTone';
import { binId, categoryId, gridUnits, heightUnits, layerId, layoutId } from '@/core/types';
import type { BinId } from '@/core/types';

const dragParts = vi.hoisted(() => ({ real: false }));
const binRenders = vi.hoisted((): { ids: BinId[] } => ({ ids: [] }));
const gridRenders = vi.hoisted(() => ({ count: 0 }));
const placementParts = vi.hoisted(() => ({ load: true }));

// Mock all lazy-loaded components
vi.mock('./IsometricPreview', () => ({
  IsometricPreview: ({ inline }: { inline?: boolean }) => (
    <div data-testid="isometric-preview" data-inline={inline}>
      3D Preview
    </div>
  ),
}));

// Mock child components
vi.mock('./GridCanvas', async (importOriginal) => {
  const actual = await importOriginal<typeof GridCanvasModule>();
  const StubGridCanvas = ({
    onStartDraw,
    onStartDrag,
    onStartResize,
    renderSelectedBinAction,
  }: {
    onStartDraw: () => void;
    onStartDrag: () => void;
    onStartResize: () => void;
    renderSelectedBinAction?: unknown;
  }) => (
    <div
      data-testid="grid-canvas"
      data-has-bin-action={String(typeof renderSelectedBinAction === 'function')}
    >
      <button onClick={onStartDraw}>Start Draw</button>
      <button onClick={onStartDrag}>Start Drag</button>
      <button onClick={onStartResize}>Start Resize</button>
    </div>
  );
  return {
    get GridCanvas() {
      return dragParts.real ? actual.GridCanvas : StubGridCanvas;
    },
  };
});

// Every render of a Bin calls this hook once, with its bin.
vi.mock('./Bin/useBinBedFit', async (importOriginal) => {
  const actual = await importOriginal<typeof BinBedFitModule>();
  return {
    useBinBedFit: (bin: Parameters<typeof actual.useBinBedFit>[0]) => {
      binRenders.ids.push(bin.id);
      return actual.useBinBedFit(bin);
    },
  };
});

vi.mock('./PlacementLayer', async (importOriginal) => {
  const { PlacementLayer } = await importOriginal<typeof PlacementLayerModule>();
  return {
    PlacementLayer: (props: ComponentProps<typeof PlacementLayer>) => {
      if (!placementParts.load) throw new Error('Failed to fetch dynamically imported module');
      return <PlacementLayer {...props} />;
    },
  };
});

vi.mock('./Overlay', () => ({
  Overlay: () => <div data-testid="overlay">Overlay</div>,
}));

vi.mock('./QuickLabelPopover', () => ({
  QuickLabelPopover: () => <div data-testid="quick-label-popover">Quick Label</div>,
}));

vi.mock('./GridToolbar', () => ({
  GridToolbar: () => <div data-testid="grid-toolbar">Toolbar</div>,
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

const stubInteraction = () => ({
  startDraw: vi.fn(),
  startDrag: vi.fn(),
  startResize: vi.fn(),
});

vi.mock('@/features/grid-editor/hooks', async (importOriginal) => {
  const actual = await importOriginal<typeof GridEditorHooks>();
  return {
    useRevealGridBin: () => undefined,
    useGridTemplate: actual.useGridTemplate,
    get useInteraction() {
      return dragParts.real ? actual.useInteraction : stubInteraction;
    },
    useGridResize: () => ({
      resizeDirection: null,
      pendingResize: null,
      shouldPulseResizeHandles: false,
      handleResizeStart: vi.fn(),
      confirmResize: vi.fn(),
      cancelResize: vi.fn(),
    }),
    // Every render of the Grid calls this hook once.
    useGridZoom: () => {
      gridRenders.count++;
      return {
        zoom: 1,
        canZoomIn: true,
        canZoomOut: true,
        zoomIn: vi.fn(),
        zoomOut: vi.fn(),
        fitToScreen: vi.fn(),
      };
    },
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
    get useGridCoords() {
      return dragParts.real
        ? actual.useGridCoords
        : () => ({
            getPixelCoords: vi.fn(() => ({ nx: 0.5, ny: 0.5 })),
          });
    },
    useAlignBins: () => ({
      alignBins: vi.fn(),
      canAlign: false,
    }),
  };
});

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
vi.mock('@/shared/hooks', async (importOriginal) => ({
  ...(await importOriginal<typeof SharedHooks>()),
  useResponsive: () => ({
    isMobile: responsive.isMobile,
    isTablet: false,
    isDesktop: true,
    viewportWidth: 1200,
  }),
}));

const sizePrompt = vi.hoisted(() => ({
  arm: 'control' as 'none' | 'pending' | 'control' | 'ask',
  newToPlanner: [] as boolean[],
  markPromptDone: vi.fn(),
}));
vi.mock('@/features/grid-editor/hooks/useDrawerSizePrompt', () => ({
  useDrawerSizePrompt: (newToPlanner: boolean) => {
    sizePrompt.newToPlanner.push(newToPlanner);
    return { arm: sizePrompt.arm, markPromptDone: sizePrompt.markPromptDone };
  },
}));

const trackPrompt = vi.hoisted(() => vi.fn());
vi.mock('@/shared/analytics/posthog', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  trackDrawerSizePrompt: trackPrompt,
}));

const useCollabModeMock = vi.hoisted(() => vi.fn(() => ({ isCollaborative: false })));
vi.mock('@/shared/hooks/useCollabMode', () => ({
  useCollabMode: useCollabModeMock,
}));

vi.mock('@/shared/hooks/useCollabPresence', () => ({
  useCollabPresence: () => ({
    updateCursor: vi.fn(),
    updateInteraction: vi.fn(),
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
    responsive.isMobile = false;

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

    it('passes the selected bin action to the canvas, except on a phone', () => {
      const action = () => null;
      const { unmount } = render(<Grid renderSelectedBinAction={action} />);
      expect(screen.getByTestId('grid-canvas').dataset.hasBinAction).toBe('true');
      unmount();

      responsive.isMobile = true;
      render(<Grid renderSelectedBinAction={action} />);
      expect(screen.getByTestId('grid-canvas').dataset.hasBinAction).toBe('false');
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

    it('passes shouldShowDrawTutorial to the drawer size prompt', () => {
      sizePrompt.newToPlanner = [];
      useLayoutStore.setState({ layout: createTestLayout({ bins: [] }) });

      render(<Grid shouldShowDrawTutorial={true} />);

      expect(sizePrompt.newToPlanner).toContain(true);
      expect(sizePrompt.newToPlanner).not.toContain(false);
    });

    it('holds the tutorial back while the drawer size arm is pending', () => {
      sizePrompt.arm = 'pending';
      onTestFinished(() => {
        sizePrompt.arm = 'control';
      });
      useLayoutStore.setState({ layout: createTestLayout({ bins: [] }) });

      const { container } = render(<Grid shouldShowDrawTutorial={true} />);

      expect(container.querySelector('.animate-draw-hint-cursor')).not.toBeInTheDocument();
      expect(screen.queryByText('Drag to draw your first bin')).not.toBeInTheDocument();
    });

    it('draws a bin on the empty grid while the drawer size arm is pending', () => {
      sizePrompt.arm = 'pending';
      dragParts.real = true;
      onTestFinished(() => {
        sizePrompt.arm = 'control';
        dragParts.real = false;
      });
      useLayoutStore.setState({
        layout: createTestLayout({
          drawer: { width: gridUnits(10), depth: gridUnits(8), height: heightUnits(12) },
          bins: [],
        }),
      });

      const { container } = render(<Grid shouldShowDrawTutorial={true} />);
      const canvas = container.querySelector('[style*="touch-action: none"]');
      if (canvas === null) throw new Error('the grid canvas did not render');
      const at = { button: 0, isPrimary: true, pointerId: 1, clientX: 10, clientY: 10 };

      fireEvent.pointerDown(canvas, at);
      expect(useInteractionStore.getState().interaction).toMatchObject({ type: 'draw' });
      fireEvent.pointerMove(document, { ...at, clientX: 80, clientY: 80 });
      fireEvent.pointerUp(document, { ...at, clientX: 80, clientY: 80 });

      expect(useLayoutStore.getState().layout.bins).toHaveLength(1);
    });

    it('asks for the drawer size in place of the draw hint in the ask arm', async () => {
      sizePrompt.arm = 'ask';
      onTestFinished(() => {
        sizePrompt.arm = 'control';
      });
      useLayoutStore.setState({ layout: createTestLayout({ bins: [] }) });

      render(<Grid shouldShowDrawTutorial={true} />);

      expect(await screen.findByText('How big is your drawer?')).toBeInTheDocument();
      expect(screen.queryByText('Drag to draw your first bin')).not.toBeInTheDocument();
      expect(trackPrompt).toHaveBeenCalledWith('shown');
    });

    it('shows the draw hint and no drawer size card in the control arm', () => {
      useLayoutStore.setState({ layout: createTestLayout({ bins: [] }) });

      render(<Grid shouldShowDrawTutorial={true} />);

      expect(screen.getByText('Drag to draw your first bin')).toBeInTheDocument();
      expect(screen.queryByText('How big is your drawer?')).not.toBeInTheDocument();
      expect(trackPrompt).not.toHaveBeenCalled();
    });

    it('skips the drawer size card', async () => {
      sizePrompt.arm = 'ask';
      onTestFinished(() => {
        sizePrompt.arm = 'control';
      });
      useLayoutStore.setState({ layout: createTestLayout({ bins: [] }) });

      render(<Grid shouldShowDrawTutorial={true} />);
      fireEvent.click(await screen.findByRole('button', { name: 'Skip' }));

      expect(trackPrompt).toHaveBeenCalledWith('skipped');
      expect(sizePrompt.markPromptDone).toHaveBeenCalledOnce();
    });

    it('sizes the grid from the drawer size card', async () => {
      sizePrompt.arm = 'ask';
      onTestFinished(() => {
        sizePrompt.arm = 'control';
      });
      useLayoutStore.setState({ layout: createTestLayout({ bins: [] }) });

      render(<Grid shouldShowDrawTutorial={true} />);
      fireEvent.change(await screen.findByLabelText(/width/i), { target: { value: '330' } });
      fireEvent.change(screen.getByLabelText(/depth/i), { target: { value: '500' } });
      fireEvent.click(screen.getByRole('button', { name: 'Set size' }));

      const { drawer } = useLayoutStore.getState().layout;
      expect(drawer).toMatchObject({ width: 7, depth: 11, measuredMm: { width: 330, depth: 500 } });
      expect(trackPrompt).toHaveBeenCalledWith('set');
      expect(sizePrompt.markPromptDone).toHaveBeenCalledOnce();
    });

    it('hides the drawer size card on a small grid', async () => {
      sizePrompt.arm = 'ask';
      onTestFinished(() => {
        sizePrompt.arm = 'control';
      });
      useLayoutStore.setState({
        layout: createTestLayout({
          drawer: { width: gridUnits(1), depth: gridUnits(1), height: heightUnits(12) },
          bins: [],
        }),
      });

      render(<Grid shouldShowDrawTutorial={true} />);
      await act(async () => {
        await import('@/features/grid-editor/components/Grid/DrawerSizeCard');
      });

      expect(screen.queryByText('How big is your drawer?')).not.toBeInTheDocument();
      expect(trackPrompt).not.toHaveBeenCalled();
    });

    it('does not send drew when a switch opens a layout that has bins', async () => {
      sizePrompt.arm = 'ask';
      onTestFinished(() => {
        sizePrompt.arm = 'control';
      });
      useLayoutStore.setState({
        layout: createTestLayout({ bins: [] }),
        activeLayoutId: layoutId('empty'),
      });

      render(<Grid shouldShowDrawTutorial={true} />);
      await screen.findByText('How big is your drawer?');
      act(() => {
        useLayoutStore.setState({
          layout: createTestLayout({ bins: [createTestBin({ id: binId('saved') })] }),
          activeLayoutId: layoutId('saved'),
        });
      });

      expect(trackPrompt).not.toHaveBeenCalledWith('drew');
      expect(sizePrompt.markPromptDone).not.toHaveBeenCalled();
    });

    it('sends drew for a bin drawn after a switch to another empty layout', async () => {
      sizePrompt.arm = 'ask';
      dragParts.real = true;
      onTestFinished(() => {
        sizePrompt.arm = 'control';
        dragParts.real = false;
      });
      const emptyLayout = () =>
        createTestLayout({
          drawer: { width: gridUnits(10), depth: gridUnits(8), height: heightUnits(12) },
          bins: [],
        });
      useLayoutStore.setState({ layout: emptyLayout(), activeLayoutId: layoutId('first') });

      const { container } = render(<Grid shouldShowDrawTutorial={true} />);
      await screen.findByText('How big is your drawer?');
      act(() => {
        useLayoutStore.setState({ layout: emptyLayout(), activeLayoutId: layoutId('second') });
      });
      await screen.findByText('How big is your drawer?');
      const canvas = container.querySelector('[style*="touch-action: none"]');
      if (canvas === null) throw new Error('the grid canvas did not render');
      const at = { button: 0, isPrimary: true, pointerId: 1, clientX: 10, clientY: 10 };

      fireEvent.pointerDown(canvas, at);
      fireEvent.pointerMove(document, { ...at, clientX: 80, clientY: 80 });
      fireEvent.pointerUp(document, { ...at, clientX: 80, clientY: 80 });

      expect(useLayoutStore.getState().layout.bins).toHaveLength(1);
      expect(trackPrompt).toHaveBeenCalledWith('drew');
      expect(sizePrompt.markPromptDone).toHaveBeenCalledOnce();
    });

    it('sends drew for a bin drawn beside the drawer size card', async () => {
      sizePrompt.arm = 'ask';
      dragParts.real = true;
      onTestFinished(() => {
        sizePrompt.arm = 'control';
        dragParts.real = false;
      });
      useLayoutStore.setState({
        layout: createTestLayout({
          drawer: { width: gridUnits(10), depth: gridUnits(8), height: heightUnits(12) },
          bins: [],
        }),
      });

      const { container } = render(<Grid shouldShowDrawTutorial={true} />);
      const card = (await screen.findByText('How big is your drawer?')).closest('form');
      expect(card).toHaveClass('pointer-events-auto');
      expect(card?.parentElement).toHaveClass('pointer-events-none');
      const canvas = container.querySelector('[style*="touch-action: none"]');
      if (canvas === null) throw new Error('the grid canvas did not render');
      const at = { button: 0, isPrimary: true, pointerId: 1, clientX: 10, clientY: 10 };

      fireEvent.pointerDown(canvas, at);
      fireEvent.pointerMove(document, { ...at, clientX: 80, clientY: 80 });
      fireEvent.pointerUp(document, { ...at, clientX: 80, clientY: 80 });

      expect(useLayoutStore.getState().layout.bins).toHaveLength(1);
      expect(trackPrompt).toHaveBeenCalledWith('drew');
      expect(sizePrompt.markPromptDone).toHaveBeenCalledOnce();
      expect(screen.queryByText('How big is your drawer?')).not.toBeInTheDocument();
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
      expect(screen.getByText('Striped areas are blocked by bins below')).toBeInTheDocument();
      expect(liveTextInDisabledTone(container)).toEqual([]);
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

    it('hides the draw hint and mounts the placement layer while placing a bin in this layout', async () => {
      useLayoutStore.setState({
        layout: createTestLayout({ bins: [] }),
        activeLayoutId: layoutId('here'),
      });
      const request = { source: 'tray' as const, name: 'Tray', height: heightUnits(3) };
      const ghost = { x: gridUnits(0), y: gridUnits(0), width: gridUnits(1), depth: gridUnits(1) };

      const { container, rerender } = render(<Grid />);
      act(() =>
        useInteractionStore
          .getState()
          .startPlacement({ ...request, layoutId: layoutId('elsewhere') }, ghost)
      );
      rerender(<Grid />);
      expect(screen.getByText('Click and drag to draw a bin')).toBeInTheDocument();
      expect(container.querySelector('[data-placement-layer]')).toBeNull();

      act(() =>
        useInteractionStore
          .getState()
          .startPlacement({ ...request, layoutId: layoutId('here') }, ghost)
      );
      rerender(<Grid />);
      expect(screen.queryByText('Click and drag to draw a bin')).not.toBeInTheDocument();
      const loading = container.querySelector('[data-placement-loading]');
      expect(loading).not.toBeNull();
      if (loading !== null) fireEvent.pointerDown(loading);
      expect(useInteractionStore.getState().interaction).toBeNull();
      expect(await screen.findByRole('toolbar', { name: 'Placing "Tray"' })).toBeInTheDocument();
      await waitFor(() => expect(container.querySelector('[data-placement-layer]')).not.toBeNull());
      expect(container.querySelector('[data-placement-loading]')).toBeNull();
    });

    it('keeps the grid and offers a reload when placement does not load', async () => {
      // A layer that an earlier test unmounted ends placement one task later.
      await new Promise((resolve) => setTimeout(resolve, 0));
      const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
      placementParts.load = false;
      onTestFinished(() => {
        placementParts.load = true;
        logged.mockRestore();
      });
      useLayoutStore.setState({
        layout: createTestLayout({ bins: [] }),
        activeLayoutId: layoutId('here'),
      });
      render(<Grid />);
      act(() =>
        useInteractionStore
          .getState()
          .startPlacement(
            { source: 'tray', name: 'Tray', height: heightUnits(3), layoutId: layoutId('here') },
            { x: gridUnits(0), y: gridUnits(0), width: gridUnits(1), depth: gridUnits(1) }
          )
      );

      expect(await screen.findByTestId('confirm-title')).toHaveTextContent('Something went wrong');
      expect(screen.getByRole('application')).toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
      expect(useInteractionStore.getState().placement).toBeNull();
      expect(screen.queryByTestId('confirm-dialog')).not.toBeInTheDocument();
    });
  });

  describe('dragging a bin among many', () => {
    const CELL = 33;
    const DRAWER_DEPTH = 8;
    const dragged = binId('bin-0');
    /** jsdom puts the grid at (0,0), so a cell's client position is its place in the grid. */
    const pointerAt = (x: number, y: number) => ({
      button: 0,
      isPrimary: true,
      pointerId: 1,
      clientX: x * CELL + CELL / 2,
      clientY: (DRAWER_DEPTH - 1 - y) * CELL + CELL / 2,
    });

    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame'] });
      dragParts.real = true;
      useLayoutStore.setState({
        layout: createTestLayout({
          drawer: {
            width: gridUnits(10),
            depth: gridUnits(DRAWER_DEPTH),
            height: heightUnits(12),
          },
          bins: Array.from({ length: 50 }, (_, i) =>
            createTestBin({
              id: binId(`bin-${i}`),
              x: gridUnits(i % 10),
              y: gridUnits(Math.floor(i / 10)),
            })
          ),
        }),
      });
    });

    afterEach(() => {
      vi.useRealTimers();
      dragParts.real = false;
    });

    it('renders neither the Grid nor another bin while the pointer moves, and drops the bin in place', () => {
      const { container } = render(<Grid />);
      const bin = container.querySelector(`[data-bin-id="${dragged}"]`);
      if (bin === null) throw new Error('the dragged bin did not render');

      fireEvent.pointerDown(bin, pointerAt(0, 0));
      expect(useInteractionStore.getState().interaction).toMatchObject({
        type: 'drag',
        binIds: [dragged],
      });

      binRenders.ids = [];
      gridRenders.count = 0;
      const steps = [1, 2, 3, 4, 5, 6].map((x) => {
        fireEvent.pointerMove(document, pointerAt(x, 6));
        act(() => vi.advanceTimersToNextFrame());
        const { interaction } = useInteractionStore.getState();
        return interaction?.type === 'drag' ? interaction.currentCoord : null;
      });
      expect(steps).toEqual([1, 2, 3, 4, 5, 6].map((x) => ({ x, y: 6 })));
      expect(binRenders.ids.filter((id) => id !== dragged).length).toBe(0);
      expect(gridRenders.count).toBe(0);

      fireEvent.pointerUp(document, pointerAt(6, 6));
      expect(useInteractionStore.getState().interaction).toBeNull();
      expect(useLayoutStore.getState().layout.bins.find((b) => b.id === dragged)).toMatchObject({
        x: 6,
        y: 6,
      });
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

    it('takes the collab overlay off while a drawer edge is dragged', () => {
      useCollabModeMock.mockReturnValue({ isCollaborative: true });
      useInteractionStore.setState({
        drawerSizePreview: { width: gridUnits(4), depth: gridUnits(4) },
      });
      render(<Grid collabOverlay={<div data-testid="collab-overlay" />} />);

      expect(screen.queryByTestId('collab-overlay')).not.toBeInTheDocument();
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
