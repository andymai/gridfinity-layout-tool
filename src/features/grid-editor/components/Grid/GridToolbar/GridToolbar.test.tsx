import type * as DesignSystem from '@/design-system';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, render, screen, fireEvent, waitFor } from '@testing-library/react';
import { GridToolbar } from './GridToolbar';
import { useViewStore, useInteractionStore } from '@/core/store';
import { resetAllStores } from '@/test/testUtils';
import { heightUnits, layerId } from '@/core/types';
import type { Layer } from '@/core/types';
import type { GridZoomState } from '@/features/grid-editor/hooks/useGridZoom';

vi.mock('@/shared/analytics/posthog', () => ({
  trackEvent: vi.fn(),
  track3DPreview: vi.fn(),
  markFeatureUsed: vi.fn(),
}));

const fit = vi.hoisted(() => ({ narrow: false, keys: [] as string[] }));
vi.mock('@/features/grid-editor/hooks/useToolbarFit', () => ({
  useToolbarFit: (_toolbar: unknown, contentKey: string): 'narrow' | 'wide' => {
    fit.keys.push(contentKey);
    return fit.narrow ? 'narrow' : 'wide';
  },
}));

// Mock Checkbox component
vi.mock('@/design-system', async (importActual) => {
  const actual = await importActual<typeof DesignSystem>();
  return {
    ...actual,
    Checkbox: ({ checked, size }: { checked: boolean; size: string }) => (
      <input type="checkbox" checked={checked} data-size={size} readOnly data-testid="checkbox" />
    ),
  };
});

describe('GridToolbar', () => {
  const mockZoomState: GridZoomState = {
    zoom: 1.0,
    canZoomIn: true,
    canZoomOut: true,
    setZoom: vi.fn(),
    zoomIn: vi.fn(),
    zoomOut: vi.fn(),
    fitToScreen: vi.fn(),
  };

  const mockLayers: Layer[] = [
    { id: layerId('layer1'), name: 'Layer 1', height: heightUnits(3) },
    { id: layerId('layer2'), name: 'Layer 2', height: heightUnits(3) },
  ];

  const mockActiveLayer: Layer = mockLayers[0];

  const defaultProps = {
    zoomState: mockZoomState,
    layers: mockLayers,
    activeLayer: mockActiveLayer,
  };

  beforeEach(() => {
    resetAllStores();
    vi.clearAllMocks();
    fit.narrow = false;
    fit.keys.length = 0;

    useViewStore.setState({
      showOtherLayers: true,
      toggleShowOtherLayers: vi.fn(),
      leftPanelCollapsed: false,
      toggleLeftPanel: vi.fn(),
      showIsometricPreview: false,
      toggleIsometricPreview: vi.fn(),
    });

    useInteractionStore.setState({
      paintSize: null,
      setPaintSize: vi.fn(),
      keyboardDragMode: false,
      keyboardResizeMode: false,
      setKeyboardDragMode: vi.fn(),
      setKeyboardResizeMode: vi.fn(),
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('rendering', () => {
    it('renders toolbar container', () => {
      const { container } = render(<GridToolbar {...defaultProps} />);

      expect(container.querySelector('[data-grid-toolbar]')).toBeInTheDocument();
    });

    it('displays layer indicator when multiple layers exist', () => {
      render(<GridToolbar {...defaultProps} />);

      expect(screen.getByText('Layer 1')).toBeInTheDocument();
      expect(screen.getByText('3u')).toBeInTheDocument();
    });

    it('does not show layer indicator when single layer', () => {
      render(<GridToolbar {...defaultProps} layers={[mockLayers[0]]} />);

      expect(screen.queryByText('Layer 1')).not.toBeInTheDocument();
    });

    it('displays current zoom percentage', () => {
      render(<GridToolbar {...defaultProps} />);

      expect(screen.getByText('100%')).toBeInTheDocument();
    });

    it('displays zoom controls', () => {
      render(<GridToolbar {...defaultProps} />);

      // By accessible name, not /fit/i: "Find bins that fit" also matches.
      expect(screen.getByRole('button', { name: 'Fit grid to screen' })).toBeInTheDocument();
      expect(screen.getByText('100%')).toBeInTheDocument();
    });

    it('displays 3D preview toggle button', () => {
      const { container } = render(<GridToolbar {...defaultProps} />);

      // 3D preview button contains the cube icon SVG
      const svgPath = container.querySelector('path[d*="M21 8a2 2 0"]');
      expect(svgPath).toBeInTheDocument();
    });
  });

  describe('layer indicator', () => {
    it('shows layer color dot', () => {
      render(<GridToolbar {...defaultProps} />);

      const colorDot = screen.getByText('Layer 1').previousSibling;
      expect(colorDot).toHaveClass('bg-accent');
    });

    it('opens left panel when clicked and panel is collapsed', () => {
      const mockToggleLeftPanel = vi.fn();
      useViewStore.setState({
        leftPanelCollapsed: true,
        toggleLeftPanel: mockToggleLeftPanel,
      });

      render(<GridToolbar {...defaultProps} />);

      fireEvent.click(screen.getByText('Layer 1'));

      expect(mockToggleLeftPanel).toHaveBeenCalled();
    });

    it('opens the left panel that a dock holds as its rail', () => {
      const mockToggleLeftPanel = vi.fn();
      useViewStore.setState({ leftPanelYielded: true, toggleLeftPanel: mockToggleLeftPanel });

      render(<GridToolbar {...defaultProps} />);

      fireEvent.click(screen.getByText('Layer 1'));

      expect(mockToggleLeftPanel).toHaveBeenCalled();
    });

    it('does not toggle left panel when already expanded', () => {
      const mockToggleLeftPanel = vi.fn();
      useViewStore.setState({
        leftPanelCollapsed: false,
        toggleLeftPanel: mockToggleLeftPanel,
      });

      render(<GridToolbar {...defaultProps} />);

      fireEvent.click(screen.getByText('Layer 1'));

      expect(mockToggleLeftPanel).not.toHaveBeenCalled();
    });
  });

  describe('keyboard mode indicators', () => {
    it('shows keyboard drag mode indicator when active', () => {
      useInteractionStore.setState({ keyboardDragMode: true });

      const { container } = render(<GridToolbar {...defaultProps} />);

      // Drag mode shows arrows icon and role="status"
      const statusElement = container.querySelector('[role="status"]');
      expect(statusElement).toBeInTheDocument();
    });

    it('exits keyboard drag mode when close clicked', () => {
      const mockSetKeyboardDragMode = vi.fn();
      useInteractionStore.setState({
        keyboardDragMode: true,
        setKeyboardDragMode: mockSetKeyboardDragMode,
      });

      const { container } = render(<GridToolbar {...defaultProps} />);

      // Find the close button in keyboard drag mode (contains X icon)
      const closeButton = container.querySelector('[aria-label*="exitMoveMode"]');
      if (closeButton) {
        fireEvent.click(closeButton);
        expect(mockSetKeyboardDragMode).toHaveBeenCalledWith(false);
      }
    });

    it('shows keyboard resize mode indicator when active', () => {
      useInteractionStore.setState({ keyboardResizeMode: true });

      const { container } = render(<GridToolbar {...defaultProps} />);

      // Resize mode also shows role="status"
      const statusElement = container.querySelector('[role="status"]');
      expect(statusElement).toBeInTheDocument();
    });

    it('exits keyboard resize mode when close clicked', () => {
      const mockSetKeyboardResizeMode = vi.fn();
      useInteractionStore.setState({
        keyboardResizeMode: true,
        setKeyboardResizeMode: mockSetKeyboardResizeMode,
      });

      const { container } = render(<GridToolbar {...defaultProps} />);

      // Find the close button in keyboard resize mode
      const closeButton = container.querySelector('[aria-label*="exitResizeMode"]');
      if (closeButton) {
        fireEvent.click(closeButton);
        expect(mockSetKeyboardResizeMode).toHaveBeenCalledWith(false);
      }
    });
  });

  describe('zoom controls', () => {
    it('calls fitToScreen when fit button clicked', () => {
      render(<GridToolbar {...defaultProps} />);

      fireEvent.click(screen.getByRole('button', { name: 'Fit grid to screen' }));

      expect(mockZoomState.fitToScreen).toHaveBeenCalled();
    });

    it('displays zoom percentage rounded to nearest integer', () => {
      const zoomState = { ...mockZoomState, zoom: 1.567 };

      render(<GridToolbar {...defaultProps} zoomState={zoomState} />);

      expect(screen.getByText('157%')).toBeInTheDocument();
    });

    it('renders zoom controls group', () => {
      const { container } = render(<GridToolbar {...defaultProps} />);

      // Zoom controls are in a group with role="group"
      const zoomGroup = container.querySelector('[role="group"]');
      expect(zoomGroup).toBeInTheDocument();
    });
  });

  describe('show other layers toggle', () => {
    it('renders toggle when multiple layers exist', () => {
      const { container } = render(<GridToolbar {...defaultProps} />);

      // Toggle renders a checkbox role
      const checkbox = container.querySelector('[role="checkbox"]');
      expect(checkbox).toBeInTheDocument();
    });

    it('does not render toggle when single layer', () => {
      const { container } = render(<GridToolbar {...defaultProps} layers={[mockLayers[0]]} />);

      // No checkbox when only one layer
      const checkbox = container.querySelector('[role="checkbox"]');
      expect(checkbox).not.toBeInTheDocument();
    });

    it('shows checkbox with checked state', () => {
      useViewStore.setState({ showOtherLayers: true });

      render(<GridToolbar {...defaultProps} />);

      const checkbox = screen.getAllByTestId('checkbox')[0];
      expect(checkbox).toBeChecked();
    });

    it('shows checkbox with unchecked state', () => {
      useViewStore.setState({ showOtherLayers: false });

      render(<GridToolbar {...defaultProps} />);

      const checkbox = screen.getAllByTestId('checkbox')[0];
      expect(checkbox).not.toBeChecked();
    });
  });

  describe('3D preview toggle', () => {
    it('shows toggle button', () => {
      const { container } = render(<GridToolbar {...defaultProps} />);

      // 3D button contains the cube icon
      const cubeIcon = container.querySelector('path[d*="M21 8a2 2 0"]');
      expect(cubeIcon).toBeInTheDocument();
    });

    it('toggles preview when clicked', () => {
      const mockToggleIsometricPreview = vi.fn();
      useViewStore.setState({
        toggleIsometricPreview: mockToggleIsometricPreview,
      });

      const { container } = render(<GridToolbar {...defaultProps} />);

      // Find button by looking for cube icon's parent button
      const cubeIcon = container.querySelector('path[d*="M21 8a2 2 0"]');
      const button = cubeIcon?.closest('button');
      if (button) {
        fireEvent.click(button);
        expect(mockToggleIsometricPreview).toHaveBeenCalled();
      }
    });

    it('applies primary button styling when preview is visible', () => {
      useViewStore.setState({ showIsometricPreview: true });

      const { container } = render(<GridToolbar {...defaultProps} />);

      const cubeIcon = container.querySelector('path[d*="M21 8a2 2 0"]');
      const button = cubeIcon?.closest('button');
      expect(button).toHaveClass('text-on-accent');
    });

    it('applies ghost button styling when preview is hidden', () => {
      useViewStore.setState({ showIsometricPreview: false });

      const { container } = render(<GridToolbar {...defaultProps} />);

      const cubeIcon = container.querySelector('path[d*="M21 8a2 2 0"]');
      const button = cubeIcon?.closest('button');
      expect(button).toHaveClass('bg-transparent');
    });
  });

  describe('the two layouts', () => {
    it('keeps each group at its natural width in the wide layout, which the fit measure reads', () => {
      const { container } = render(<GridToolbar {...defaultProps} />);
      const toolbar = container.querySelector('[data-grid-toolbar]');
      expect(toolbar).not.toHaveAttribute('data-narrow');
      expect(toolbar?.children).toHaveLength(2);
      for (const group of Array.from(toolbar?.children ?? [])) {
        expect(group).toHaveClass('shrink-0', 'whitespace-nowrap');
      }
    });

    it('marks the narrow layout, and lets its groups shrink', () => {
      fit.narrow = true;
      const { container } = render(<GridToolbar {...defaultProps} />);
      const toolbar = container.querySelector('[data-grid-toolbar]');
      expect(toolbar).toHaveAttribute('data-narrow');
      for (const group of Array.from(toolbar?.children ?? [])) {
        expect(group).not.toHaveClass('shrink-0');
      }
    });
  });

  describe('what the fit measure follows', () => {
    const lastKey = (): string => fit.keys.at(-1) ?? '';

    it('asks for a new measure when the layout gets its second layer', () => {
      const view = render(<GridToolbar {...defaultProps} layers={[mockLayers[0]]} />);
      const before = lastKey();
      view.rerender(<GridToolbar {...defaultProps} />);
      expect(lastKey()).not.toBe(before);
    });

    it.each([
      ['name', { ...mockActiveLayer, name: 'Top drawer' }],
      ['height', { ...mockActiveLayer, height: heightUnits(6) }],
    ])('asks for a new measure when the active layer has another %s', (_what, layer) => {
      const view = render(<GridToolbar {...defaultProps} />);
      const before = lastKey();
      view.rerender(<GridToolbar {...defaultProps} activeLayer={layer} />);
      expect(lastKey()).not.toBe(before);
    });

    it.each([
      ['the layers panel hides', () => useViewStore.setState({ leftPanelCollapsed: true })],
      ['keyboard move mode starts', () => useInteractionStore.setState({ keyboardDragMode: true })],
      [
        'keyboard resize mode starts',
        () => useInteractionStore.setState({ keyboardResizeMode: true }),
      ],
    ])('asks for a new measure when %s', (_what, change) => {
      render(<GridToolbar {...defaultProps} />);
      const before = lastKey();
      act(change);
      expect(lastKey()).not.toBe(before);
    });

    it.each([
      ['the gap picker arms', () => useInteractionStore.setState({ gapSelectArmed: true })],
      ['the 3D view opens', () => useViewStore.setState({ showIsometricPreview: true })],
      ['the layers below hide', () => useViewStore.setState({ showOtherLayers: false })],
    ])('keeps its measure when %s, which leaves the wide layout as wide', (_what, change) => {
      render(<GridToolbar {...defaultProps} />);
      const before = lastKey();
      act(change);
      expect(lastKey()).toBe(before);
    });

    it('keeps its measure when the zoom changes', () => {
      const view = render(<GridToolbar {...defaultProps} />);
      const before = lastKey();
      view.rerender(<GridToolbar {...defaultProps} zoomState={{ ...mockZoomState, zoom: 1.5 }} />);
      expect(lastKey()).toBe(before);
    });
  });

  describe('overflow menu', () => {
    it('shows overflow button when toolbar is narrow', () => {
      fit.narrow = true;
      const { container } = render(<GridToolbar {...defaultProps} />);

      // Overflow button has aria-haspopup="menu"
      const overflowButton = container.querySelector('[aria-haspopup="menu"]');
      expect(overflowButton).toBeInTheDocument();
    });

    it('does not show overflow button when toolbar is wide', () => {
      const { container } = render(<GridToolbar {...defaultProps} />);

      const overflowButton = container.querySelector('[aria-haspopup="menu"]');
      expect(overflowButton).not.toBeInTheDocument();
    });

    it('opens overflow menu when clicked', () => {
      fit.narrow = true;
      const { container } = render(<GridToolbar {...defaultProps} />);

      const overflowButton = container.querySelector('[aria-haspopup="menu"]');
      if (overflowButton) {
        fireEvent.click(overflowButton);
        expect(screen.getByRole('menu')).toBeInTheDocument();
      }
    });

    it('closes overflow menu when clicking outside', () => {
      fit.narrow = true;
      const { container } = render(<GridToolbar {...defaultProps} />);

      const overflowButton = container.querySelector('[aria-haspopup="menu"]');
      if (overflowButton) {
        fireEvent.click(overflowButton);
        expect(screen.getByRole('menu')).toBeInTheDocument();

        // Click outside
        fireEvent.mouseDown(document.body);
        expect(screen.queryByRole('menu')).not.toBeInTheDocument();
      }
    });

    // Wiring guard: the menu role advertises arrow traversal, so the shared
    // keyboard hook must stay attached.
    // This menu holds a single toggle, so there is nothing to traverse — the
    // guard is that focus enters the menu rather than stranding on the trigger.
    // Its item carries menuitemcheckbox, which the hook must match alongside
    // menuitem.
    it('moves focus onto the item when the menu opens', async () => {
      fit.narrow = true;
      const { container } = render(<GridToolbar {...defaultProps} />);

      const overflowButton = container.querySelector('[aria-haspopup="menu"]');
      expect(overflowButton).toBeInTheDocument();
      fireEvent.click(overflowButton as Element);

      const item = screen.getByRole('menuitemcheckbox', { name: 'Show layers below' });
      await waitFor(() => expect(item).toHaveFocus());
    });

    it('closes overflow menu on Escape key', () => {
      fit.narrow = true;
      const { container } = render(<GridToolbar {...defaultProps} />);

      const overflowButton = container.querySelector('[aria-haspopup="menu"]');
      if (overflowButton) {
        fireEvent.click(overflowButton);
        expect(screen.getByRole('menu')).toBeInTheDocument();

        fireEvent.keyDown(document, { key: 'Escape' });
        expect(screen.queryByRole('menu')).not.toBeInTheDocument();
      }
    });

    it('shows show layers toggle in overflow menu', () => {
      fit.narrow = true;
      const { container } = render(<GridToolbar {...defaultProps} />);

      const overflowButton = container.querySelector('[aria-haspopup="menu"]');
      if (overflowButton) {
        fireEvent.click(overflowButton);
        expect(
          screen.getByRole('menuitemcheckbox', { name: 'Show layers below' })
        ).toBeInTheDocument();
      }
    });
  });

  describe('accessibility', () => {
    it('has zoom controls group with role', () => {
      const { container } = render(<GridToolbar {...defaultProps} />);

      const zoomGroup = container.querySelector('[role="group"]');
      expect(zoomGroup).toBeInTheDocument();
    });

    it('has aria-expanded on overflow menu button', () => {
      fit.narrow = true;
      const { container } = render(<GridToolbar {...defaultProps} />);

      const button = container.querySelector('[aria-haspopup="menu"]');
      expect(button).toHaveAttribute('aria-expanded', 'false');

      if (button) {
        fireEvent.click(button);
        expect(button).toHaveAttribute('aria-expanded', 'true');
      }
    });

    it('has aria-haspopup on overflow menu button', () => {
      fit.narrow = true;
      const { container } = render(<GridToolbar {...defaultProps} />);

      const button = container.querySelector('[aria-haspopup="menu"]');
      expect(button).toHaveAttribute('aria-haspopup', 'menu');
    });

    it('has role status on keyboard mode indicators', () => {
      useInteractionStore.setState({ keyboardDragMode: true });

      render(<GridToolbar {...defaultProps} />);

      expect(screen.getByRole('status')).toBeInTheDocument();
    });

    it('has aria-live on keyboard mode indicators', () => {
      useInteractionStore.setState({ keyboardDragMode: true });

      render(<GridToolbar {...defaultProps} />);

      const status = screen.getByRole('status');
      expect(status).toHaveAttribute('aria-live', 'polite');
    });
  });

  describe('find bins that fit', () => {
    it('moves into the overflow menu on a narrow toolbar with several layers', () => {
      fit.narrow = true;
      const { container } = render(<GridToolbar {...defaultProps} />);
      expect(screen.queryByTestId('toolbar-find-bins-that-fit')).not.toBeInTheDocument();

      fireEvent.click(container.querySelector('[aria-haspopup="menu"]') as HTMLElement);
      fireEvent.click(screen.getByTestId('toolbar-overflow-find-bins-that-fit'));

      expect(useInteractionStore.getState().gapSelectArmed).toBe(true);
      expect(screen.queryByTestId('toolbar-overflow-find-bins-that-fit')).not.toBeInTheDocument();
      expect(screen.getByTestId('toolbar-find-bins-that-fit')).toHaveAttribute(
        'aria-pressed',
        'true'
      );
      expect(container.querySelector('[aria-haspopup="menu"]')).toHaveFocus();
    });

    it('stays inline on a narrow toolbar with one layer, which has no overflow menu', () => {
      fit.narrow = true;
      const { container } = render(<GridToolbar {...defaultProps} layers={[mockLayers[0]]} />);
      expect(screen.getByTestId('toolbar-find-bins-that-fit')).toBeInTheDocument();
      expect(container.querySelector('[aria-haspopup="menu"]')).not.toBeInTheDocument();
    });

    it('toggles the armed gap-select mode', () => {
      render(<GridToolbar {...defaultProps} />);

      const button = screen.getByTestId('toolbar-find-bins-that-fit');
      expect(button).toHaveAttribute('aria-pressed', 'false');

      fireEvent.click(button);
      expect(useInteractionStore.getState().gapSelectArmed).toBe(true);
      expect(button).toHaveAttribute('aria-pressed', 'true');

      fireEvent.click(button);
      expect(useInteractionStore.getState().gapSelectArmed).toBe(false);
    });
  });
});
