import type * as DesignSystem from '@/design-system';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render, screen, fireEvent, within } from '@testing-library/react';
import { Sidebar } from '@/shell/Sidebar';
import { useLayoutStore } from '@/core/store';
import { useSelectionStore } from '@/core/store/selection';
import { useViewStore } from '@/core/store/view';
import { useHalfGridModeStore } from '@/core/store/halfGridMode';
import { createTestBin, createTestLayout, resetAllStores } from '@/test/testUtils';
import { gridUnits, layoutId } from '@/core/types';
import { layoutCommands } from '@/test/layoutCommands';

// Mock child components to isolate Sidebar tests
vi.mock('@/features/layers/components/ActiveLayerPanel', () => ({
  ActiveLayerPanel: () => <div data-testid="active-layer-panel">ActiveLayerPanel</div>,
}));

vi.mock('@/features/layers/components/LayerPanel', () => ({
  LayerPanel: () => <div data-testid="layer-panel">LayerPanel</div>,
}));

vi.mock('@/features/categories/components/CategoriesPanel', () => ({
  CategoriesPanel: () => <div data-testid="categories-panel">CategoriesPanel</div>,
}));

vi.mock('@/design-system', async () => ({
  ...(await vi.importActual<typeof DesignSystem>('@/design-system')),
  Collapsible: ({ children, title }: { children: React.ReactNode; title: string }) => (
    <div data-testid={`collapsible-${title.toLowerCase().replace(/\s+/g, '-')}`}>
      <div>{title}</div>
      <div>{children}</div>
    </div>
  ),
}));

vi.mock('@/shared/components/ConfirmDialog', () => ({
  ConfirmDialog: ({
    isOpen,
    onConfirm,
    onCancel,
    title,
    message,
  }: {
    isOpen: boolean;
    onConfirm: () => void;
    onCancel: () => void;
    title: string;
    message: string;
  }) =>
    isOpen ? (
      <div data-testid="confirm-dialog">
        <span data-testid="dialog-title">{title}</span>
        <span data-testid="dialog-message">{message}</span>
        <button data-testid="confirm-btn" onClick={onConfirm}>
          Confirm
        </button>
        <button data-testid="cancel-btn" onClick={onCancel}>
          Cancel
        </button>
      </div>
    ) : null,
}));

vi.mock('@/shared/hooks/useResponsive', () => ({
  useResponsive: () => ({ isDesktop: true, isMobile: false, isTablet: false }),
}));

describe('Sidebar', () => {
  beforeEach(() => {
    resetAllStores();
    vi.clearAllMocks();
    // Set activeLayerId to match the default layer
    const defaultLayerId = useLayoutStore.getState().layout.layers[0]?.id;
    if (defaultLayerId) {
      useSelectionStore.setState({ activeLayerId: defaultLayerId });
    }
  });

  describe('collapsed state', () => {
    it('renders expanded by default', () => {
      render(<Sidebar />);

      expect(screen.getByText('Tools')).toBeInTheDocument();
    });

    it('shows collapse button when expanded', () => {
      render(<Sidebar />);

      expect(screen.getByLabelText('Collapse left panel')).toBeInTheDocument();
    });

    it('collapses when collapse button clicked', () => {
      render(<Sidebar />);

      fireEvent.click(screen.getByLabelText('Collapse left panel'));

      expect(useViewStore.getState().leftPanelCollapsed).toBe(true);
    });

    it('shows expand button when collapsed', () => {
      useViewStore.setState({ leftPanelCollapsed: true });

      render(<Sidebar />);

      expect(screen.getByLabelText('Expand left panel')).toBeInTheDocument();
    });

    it('expands when expand button clicked', () => {
      useViewStore.setState({ leftPanelCollapsed: true });

      render(<Sidebar />);

      fireEvent.click(screen.getByLabelText('Expand left panel'));

      expect(useViewStore.getState().leftPanelCollapsed).toBe(false);
    });

    it('shows as its rail for a dock that needs the room, and comes back beside it', () => {
      useViewStore.setState({ leftPanelYielded: true });

      render(<Sidebar />);

      fireEvent.click(screen.getByLabelText('Expand left panel'));

      expect(useViewStore.getState()).toMatchObject({
        leftPanelPeek: true,
        leftPanelCollapsed: false,
      });
      expect(screen.getByLabelText('Collapse left panel')).toBeInTheDocument();
    });

    it('hides content when collapsed', () => {
      useViewStore.setState({ leftPanelCollapsed: true });

      render(<Sidebar />);

      expect(screen.queryByText('Tools')).not.toBeInTheDocument();
    });
  });

  describe('nested panels', () => {
    it('renders ActiveLayerPanel', () => {
      render(<Sidebar />);

      expect(screen.getByTestId('active-layer-panel')).toBeInTheDocument();
    });

    it('renders LayerPanel', () => {
      render(<Sidebar />);

      expect(screen.getByTestId('layer-panel')).toBeInTheDocument();
    });

    it('renders CategoriesPanel', () => {
      render(<Sidebar />);

      expect(screen.getByTestId('categories-panel')).toBeInTheDocument();
    });
  });

  describe('drawer size group', () => {
    const drawerHeader = () => screen.getByRole('button', { name: /^Grid size/ });

    it('comes before the layers and the categories', () => {
      render(<Sidebar />);

      for (const id of ['active-layer-panel', 'layer-panel', 'categories-panel']) {
        const position = drawerHeader().compareDocumentPosition(screen.getByTestId(id));
        expect(position & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      }
    });

    it('opens on a layout with no bins', () => {
      useLayoutStore.setState({ layout: createTestLayout() });
      render(<Sidebar />);

      expect(drawerHeader()).toHaveAttribute('aria-expanded', 'true');
    });

    it('opens on a layout with bins', () => {
      useLayoutStore.setState({ layout: createTestLayout({ bins: [createTestBin()] }) });
      render(<Sidebar />);

      expect(drawerHeader()).toHaveAttribute('aria-expanded', 'true');
    });

    it('stays open when the first bin is drawn', () => {
      useLayoutStore.setState({ layout: createTestLayout() });
      render(<Sidebar />);

      act(() => {
        useLayoutStore.setState({ layout: createTestLayout({ bins: [createTestBin()] }) });
      });

      expect(drawerHeader()).toHaveAttribute('aria-expanded', 'true');
    });

    it('stays open when a layout with bins becomes active', () => {
      useLayoutStore.setState({ activeLayoutId: layoutId('empty'), layout: createTestLayout() });
      render(<Sidebar />);

      act(() => {
        useLayoutStore.setState({
          activeLayoutId: layoutId('with-bins'),
          layout: createTestLayout({ bins: [createTestBin()] }),
        });
      });

      expect(drawerHeader()).toHaveAttribute('aria-expanded', 'true');
    });

    it('stays closed when the reader closes it, also on another layout', () => {
      useLayoutStore.setState({
        activeLayoutId: layoutId('with-bins'),
        layout: createTestLayout({ bins: [createTestBin()] }),
      });
      render(<Sidebar />);
      fireEvent.click(drawerHeader());
      expect(drawerHeader()).toHaveAttribute('aria-expanded', 'false');

      act(() => {
        useLayoutStore.setState({ activeLayoutId: layoutId('empty'), layout: createTestLayout() });
      });

      expect(drawerHeader()).toHaveAttribute('aria-expanded', 'false');
    });
  });

  describe('grid size controls', () => {
    it('renders Grid Size section', () => {
      render(<Sidebar />);

      expect(screen.getByText('Grid size')).toBeInTheDocument();
    });

    it('renders width controls', () => {
      render(<Sidebar />);

      expect(screen.getByLabelText('Decrease Drawer width in grid units')).toBeInTheDocument();
      expect(screen.getByLabelText('Increase Drawer width in grid units')).toBeInTheDocument();
    });

    it('renders depth controls', () => {
      render(<Sidebar />);

      expect(screen.getByLabelText('Decrease Drawer depth in grid units')).toBeInTheDocument();
      expect(screen.getByLabelText('Increase Drawer depth in grid units')).toBeInTheDocument();
    });

    it('ties each size label to its field, and shows the height unit', () => {
      render(<Sidebar />);

      expect(screen.getByLabelText('Width (u)')).toBe(
        screen.getByRole('spinbutton', { name: 'Drawer width in grid units' })
      );
      expect(screen.getByLabelText('Depth (u)')).toBe(
        screen.getByRole('spinbutton', { name: 'Drawer depth in grid units' })
      );
      expect(screen.getByLabelText('Height (mm)')).toBe(
        screen.getByRole('spinbutton', { name: 'Drawer height (mm)' })
      );
    });

    it('renders height controls', () => {
      render(<Sidebar />);

      expect(screen.getByLabelText('Decrease Drawer height (mm)')).toBeInTheDocument();
      expect(screen.getByLabelText('Increase Drawer height (mm)')).toBeInTheDocument();
    });

    it('increases width when plus clicked', () => {
      render(<Sidebar />);

      const initialWidth = useLayoutStore.getState().layout.drawer.width;
      fireEvent.click(screen.getByLabelText('Increase Drawer width in grid units'));

      expect(useLayoutStore.getState().layout.drawer.width).toBe(initialWidth + 1);
    });

    it('decreases width when minus clicked', () => {
      render(<Sidebar />);

      const initialWidth = useLayoutStore.getState().layout.drawer.width;
      fireEvent.click(screen.getByLabelText('Decrease Drawer width in grid units'));

      expect(useLayoutStore.getState().layout.drawer.width).toBe(initialWidth - 1);
    });

    it('increases depth when plus clicked', () => {
      render(<Sidebar />);

      const initialDepth = useLayoutStore.getState().layout.drawer.depth;
      fireEvent.click(screen.getByLabelText('Increase Drawer depth in grid units'));

      expect(useLayoutStore.getState().layout.drawer.depth).toBe(initialDepth + 1);
    });

    it('decreases depth when minus clicked', () => {
      render(<Sidebar />);

      const initialDepth = useLayoutStore.getState().layout.drawer.depth;
      fireEvent.click(screen.getByLabelText('Decrease Drawer depth in grid units'));

      expect(useLayoutStore.getState().layout.drawer.depth).toBe(initialDepth - 1);
    });

    it('increases height when plus clicked', () => {
      render(<Sidebar />);

      const initialHeight = useLayoutStore.getState().layout.drawer.height;
      fireEvent.click(screen.getByLabelText('Increase Drawer height (mm)'));

      expect(useLayoutStore.getState().layout.drawer.height).toBe(initialHeight + 1);
    });

    it('decreases height when minus clicked', () => {
      render(<Sidebar />);

      const initialHeight = useLayoutStore.getState().layout.drawer.height;
      fireEvent.click(screen.getByLabelText('Decrease Drawer height (mm)'));

      expect(useLayoutStore.getState().layout.drawer.height).toBe(initialHeight - 1);
    });

    it('disables decrease width at minimum', () => {
      layoutCommands.updateDrawer({ width: gridUnits(0.5) });

      render(<Sidebar />);

      expect(screen.getByLabelText('Decrease Drawer width in grid units')).toBeDisabled();
    });

    it('disables decrease depth at minimum', () => {
      layoutCommands.updateDrawer({ depth: gridUnits(0.5) });

      render(<Sidebar />);

      expect(screen.getByLabelText('Decrease Drawer depth in grid units')).toBeDisabled();
    });

    it('labels the unmeasured size as the grid’s', () => {
      render(<Sidebar />);

      // Default: 10×8×12 units with 42mm grid unit
      expect(screen.getByText('Grid 420 × 336 mm')).toBeInTheDocument();
    });
  });

  describe('half-grid mode', () => {
    it('renders half-grid mode toggle', () => {
      render(<Sidebar />);

      expect(screen.getByText('Half-grid mode')).toBeInTheDocument();
      expect(screen.getByLabelText('Toggle half-grid mode')).toBeInTheDocument();
    });

    it('half-bin checkbox reflects store state', () => {
      render(<Sidebar />);

      const checkbox = screen.getByLabelText('Toggle half-grid mode');
      expect(checkbox).toHaveAttribute('aria-checked', 'false');
    });

    it('toggles half-grid mode when clicked', () => {
      render(<Sidebar />);

      fireEvent.click(screen.getByLabelText('Toggle half-grid mode'));

      expect(useHalfGridModeStore.getState().halfGridMode).toBe(true);
    });

    it('uses 0.5 step for width in half-grid mode', () => {
      useHalfGridModeStore.setState({ halfGridMode: true });

      render(<Sidebar />);

      const initialWidth = useLayoutStore.getState().layout.drawer.width;
      fireEvent.click(screen.getByLabelText('Increase Drawer width in grid units'));

      expect(useLayoutStore.getState().layout.drawer.width).toBe(initialWidth + 0.5);
    });

    it('uses 0.5 step for depth in half-grid mode', () => {
      useHalfGridModeStore.setState({ halfGridMode: true });

      render(<Sidebar />);

      const initialDepth = useLayoutStore.getState().layout.drawer.depth;
      fireEvent.click(screen.getByLabelText('Increase Drawer depth in grid units'));

      expect(useLayoutStore.getState().layout.drawer.depth).toBe(initialDepth + 0.5);
    });
  });

  describe('fractional edge controls', () => {
    it('does not show edge controls when dimensions are integers', () => {
      render(<Sidebar />);

      expect(screen.queryByText('Half-unit edge position')).not.toBeInTheDocument();
    });

    it('shows edge controls when width is fractional', () => {
      layoutCommands.updateDrawer({ width: gridUnits(10.5) });

      render(<Sidebar />);

      expect(screen.getByText('Half-unit edge position')).toBeInTheDocument();
      // The drawer label is now "Width (u)", so a bare "Width" is the fractional
      // edge control's label.
      expect(screen.getByText('Width')).toBeInTheDocument();
    });

    it('shows edge controls when depth is fractional', () => {
      layoutCommands.updateDrawer({ depth: gridUnits(8.5) });

      render(<Sidebar />);

      expect(screen.getByText('Half-unit edge position')).toBeInTheDocument();
      // The drawer label is now "Depth (u)", so a bare "Depth" is the fractional
      // edge control's label.
      expect(screen.getByText('Depth')).toBeInTheDocument();
    });

    it('shows Left/Right buttons for fractional width', () => {
      layoutCommands.updateDrawer({ width: gridUnits(10.5) });

      render(<Sidebar />);

      expect(screen.getByText('Left')).toBeInTheDocument();
      expect(screen.getByText('Right')).toBeInTheDocument();
    });

    it('shows Bottom/Top buttons for fractional depth', () => {
      layoutCommands.updateDrawer({ depth: gridUnits(8.5) });

      render(<Sidebar />);

      expect(screen.getByText('Bottom')).toBeInTheDocument();
      expect(screen.getByText('Top')).toBeInTheDocument();
    });

    it('changes fractional edge X position to start', () => {
      layoutCommands.updateDrawer({ width: gridUnits(10.5) });

      render(<Sidebar />);

      fireEvent.click(screen.getByText('Left'));

      expect(useLayoutStore.getState().layout.drawer.fractionalEdgeX).toBe('start');
    });

    it('changes fractional edge Y position to start', () => {
      layoutCommands.updateDrawer({ depth: gridUnits(8.5) });

      render(<Sidebar />);

      fireEvent.click(screen.getByText('Bottom'));

      expect(useLayoutStore.getState().layout.drawer.fractionalEdgeY).toBe('start');
    });
  });

  describe('physical units', () => {
    it('puts Fit bins to your drawer in the Grid size group, not in Physical units', () => {
      render(<Sidebar />);
      const solver = screen.getByRole('button', { name: 'Fit bins to your drawer' });

      expect(screen.getByRole('region', { name: 'Grid size' })).toContainElement(solver);
      expect(screen.getByRole('region', { name: 'Physical units' })).not.toContainElement(solver);
    });

    it('renders Physical Units section', () => {
      render(<Sidebar />);

      expect(screen.getByText('Physical units')).toBeInTheDocument();
    });

    it('renders grid unit input', () => {
      render(<Sidebar />);

      expect(screen.getByLabelText('Grid unit X')).toBeInTheDocument();
    });

    it('offers Reset to Gridfinity standard only while a unit differs from it', () => {
      render(<Sidebar />);
      const units = screen.getByRole('region', { name: 'Physical units' });
      const reset = (): HTMLElement | null =>
        within(units).queryByRole('button', { name: 'Reset to Gridfinity standard' });
      expect(reset()).not.toBeInTheDocument();

      act(() => {
        layoutCommands.setHeightUnitMm(7.5);
      });
      const button = reset();
      expect(button).toBeInTheDocument();
      expect(button).toBeEnabled();

      if (button) fireEvent.click(button);
      expect(useLayoutStore.getState().layout.heightUnitMm).toBe(7);
      expect(reset()).not.toBeInTheDocument();
    });

    it('offers Reset to Gridfinity standard for a Y pitch that differs from X, and the reset squares the grid', () => {
      render(<Sidebar />);
      expect(
        screen.queryByRole('button', { name: 'Reset to Gridfinity standard' })
      ).not.toBeInTheDocument();

      act(() => {
        layoutCommands.setGridUnitMmY(40);
      });
      expect(useLayoutStore.getState().layout.gridUnitMm).toBe(42);
      fireEvent.click(screen.getByRole('button', { name: 'Reset to Gridfinity standard' }));

      expect(useLayoutStore.getState().layout.gridUnitMmY ?? 42).toBe(42);
      expect(
        screen.queryByRole('button', { name: 'Reset to Gridfinity standard' })
      ).not.toBeInTheDocument();
    });

    it('keeps keyboard focus in Physical units after the reset takes the button away', () => {
      render(<Sidebar />);
      act(() => {
        layoutCommands.setGridUnitMm(40);
      });
      const button = screen.getByRole('button', { name: 'Reset to Gridfinity standard' });
      button.focus();
      fireEvent.click(button);

      expect(screen.getByLabelText('Grid unit X')).toHaveFocus();
    });
  });

  describe('attribution', () => {
    it('renders Gridfinity attribution', () => {
      render(<Sidebar />);

      // "Gridfinity by" is a text node, "Zack Freedman" is in a separate <a> element
      expect(screen.getByText(/Gridfinity by/)).toBeInTheDocument();
      expect(screen.getByText('Zack Freedman')).toBeInTheDocument();
    });

    it('renders tool attribution', () => {
      render(<Sidebar />);

      expect(screen.getByText(/Tool by/)).toBeInTheDocument();
      expect(screen.getByText('Andy Aragon')).toBeInTheDocument();
    });

    it('renders tip link', () => {
      render(<Sidebar />);

      expect(screen.getByText('Tip')).toBeInTheDocument();
    });
  });

  describe('learn links', () => {
    it('links to the key landing pages with crawlable hrefs', () => {
      render(<Sidebar />);

      const expectedHrefs = [
        '/docs',
        '/what-is-gridfinity',
        '/guide',
        '/gridfinity-generator',
        '/gridfinity-bin-generator',
        '/gridfinity-baseplate-generator',
        '/gridfinity-calculator',
        '/gridfinity-sizes',
        '/3d-printed-drawer-organizer',
        '/gridfinity-tool-drawer',
        '/gridfinity-kitchen-drawer',
        '/gridfinity-cutout-generator',
        '/gridfinity-software',
        '/community',
      ];
      const hrefs = Array.from(document.querySelectorAll('a')).map((a) => a.getAttribute('href'));
      expectedHrefs.forEach((href) => {
        expect(hrefs).toContain(href);
      });
    });

    it('keeps the definitional copy in the DOM while the section is collapsed', () => {
      render(<Sidebar />);

      expect(
        screen.getByText(/Gridfinity is an open-source modular storage system/)
      ).toBeInTheDocument();
      expect(screen.getByText(/heights come in 7 mm units/)).toBeInTheDocument();
    });
  });

  describe('scroll behavior', () => {
    it('handles scroll events', () => {
      render(<Sidebar />);

      const scrollContainer = document.querySelector('.overflow-y-auto');
      if (scrollContainer) {
        fireEvent.scroll(scrollContainer);
        // Should not throw
      }
    });
  });

  describe('accessibility', () => {
    it('sidebar has data-sidebar attribute', () => {
      render(<Sidebar />);

      expect(document.querySelector('[data-sidebar]')).toBeInTheDocument();
    });

    it('panel sections have data attributes', () => {
      render(<Sidebar />);

      expect(document.querySelector('[data-active-layer-panel]')).toBeInTheDocument();
      expect(document.querySelector('[data-layers-panel]')).toBeInTheDocument();
      expect(document.querySelector('[data-categories-panel]')).toBeInTheDocument();
      expect(document.querySelector('[data-grid-size-panel]')).toBeInTheDocument();
      expect(document.querySelector('[data-units-panel]')).toBeInTheDocument();
    });
  });
});
