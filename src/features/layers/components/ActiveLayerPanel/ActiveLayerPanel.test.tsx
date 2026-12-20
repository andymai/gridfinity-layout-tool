import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { ActiveLayerPanel } from '@/features/layers/components/ActiveLayerPanel';
import { useLayoutStore } from '@/core/store';
import { useSelectionStore } from '@/core/store/selection';
import { useInteractionStore } from '@/core/store/interaction';
import { useHalfGridModeStore } from '@/core/store/halfGridMode';
import { categoryId, gridUnits, heightUnits, layerId, mm } from '@/core/types';
import { STAGING_ID } from '@/core/constants';
import { resetAllStores } from '@/test/testUtils';
import { layoutCommands } from '@/test/layoutCommands';

vi.mock('@/shared/components/ConfirmDialog', () => ({
  ConfirmDialog: ({
    isOpen,
    onConfirm,
    onCancel,
    message,
  }: {
    isOpen: boolean;
    onConfirm: () => void;
    onCancel: () => void;
    message: string;
  }) =>
    isOpen ? (
      <div data-testid="confirm-dialog">
        <span>{message}</span>
        <button onClick={onConfirm}>Confirm</button>
        <button onClick={onCancel}>Cancel</button>
      </div>
    ) : null,
}));

// Mock Popover to render children inline (avoids portal issues in tests)
vi.mock('@/design-system', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    Popover: ({
      isOpen,
      children,
      'aria-label': label,
    }: {
      isOpen: boolean;
      children: React.ReactNode;
      'aria-label'?: string;
    }) =>
      isOpen ? (
        <div data-testid="size-popover" role="dialog" aria-label={label}>
          {children}
        </div>
      ) : null,
  };
});

describe('ActiveLayerPanel', () => {
  beforeEach(() => {
    resetAllStores();

    useLayoutStore.setState({
      layout: {
        version: '1.0',
        name: 'Test',
        drawer: { width: gridUnits(10), depth: gridUnits(8), height: heightUnits(12) },
        printBedSize: mm(256),
        gridUnitMm: mm(42),
        heightUnitMm: mm(7),
        categories: [{ id: categoryId('coral'), name: 'Coral', color: '#FF6B6B' }],
        layers: [{ id: layerId('layer1'), name: 'Layer 1', height: heightUnits(3) }],
        bins: [],
      },
    });

    useSelectionStore.setState({
      activeLayerId: layerId('layer1'),
      activeCategoryId: categoryId('coral'),
    });
    useInteractionStore.setState({
      paintSize: null,
    });
    useHalfGridModeStore.setState({
      halfGridMode: false,
    });
  });

  describe('rendering', () => {
    it('renders size selector button', () => {
      render(<ActiveLayerPanel />);

      expect(screen.getByText('Size brush')).toBeInTheDocument();
    });

    it('renders fill gaps button with count', () => {
      render(<ActiveLayerPanel />);

      // 10 * 8 = 80 empty cells
      expect(screen.getByText('Fill 80 gaps')).toBeInTheDocument();
    });

    it('puts Fill and Clear in one row, after Size brush', () => {
      layoutCommands.addBin({
        layerId: layerId('layer1'),
        x: gridUnits(0),
        y: gridUnits(0),
        width: gridUnits(2),
        depth: gridUnits(2),
        height: heightUnits(3),
        category: categoryId('coral'),
        label: '',
        notes: '',
      });
      render(<ActiveLayerPanel />);

      const fill = screen.getByRole('button', { name: /^Fill \d+ gaps$/ });
      const clear = screen.getByRole('button', { name: 'Clear 1 bin' });
      expect(fill.parentElement).toBe(clear.parentElement?.parentElement);
    });

    it('ends the Clear tooltip at the button, so it stays inside the sidebar', () => {
      layoutCommands.addBin({
        layerId: layerId('layer1'),
        x: gridUnits(0),
        y: gridUnits(0),
        width: gridUnits(2),
        depth: gridUnits(2),
        height: heightUnits(3),
        category: categoryId('coral'),
        label: '',
        notes: '',
      });
      render(<ActiveLayerPanel />);

      const clear = screen.getByRole('button', { name: 'Clear 1 bin' });
      const tip = clear.parentElement?.querySelector('[role="tooltip"]');
      expect(tip).toHaveTextContent('Clear 1 bin from this layer');
      expect(tip).toHaveClass('right-0');
    });

    it('returns null when no active layer', () => {
      useSelectionStore.setState({ activeLayerId: layerId('') });
      const { container } = render(<ActiveLayerPanel />);

      expect(container.firstChild).toBeNull();
    });
  });

  describe('size selector popover', () => {
    it('opens popover when size button clicked', () => {
      render(<ActiveLayerPanel />);

      fireEvent.click(screen.getByText('Size brush'));

      expect(screen.getByTestId('size-popover')).toBeInTheDocument();
    });

    it('says that Size brush opens a named dialog, and whether it is open', () => {
      render(<ActiveLayerPanel />);
      const brush = screen.getByRole('button', { name: 'Size brush' });
      expect(brush).toHaveAttribute('aria-haspopup', 'dialog');
      expect(brush).toHaveAttribute('aria-expanded', 'false');

      fireEvent.click(brush);

      expect(brush).toHaveAttribute('aria-expanded', 'true');
      expect(screen.getByRole('dialog', { name: 'Size brush' })).toBeInTheDocument();
    });

    it('moves focus into the sizes when it opens, and back to Size brush after a pick', () => {
      render(<ActiveLayerPanel />);
      const brush = screen.getByRole('button', { name: 'Size brush' });
      brush.focus();

      fireEvent.click(brush);
      const first = screen.getByRole('button', { name: 'Select paint size: 1×1' });
      expect(first).toHaveFocus();

      fireEvent.click(first);
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Size brush, 1×1' })).toHaveFocus();
    });

    it('opens on the loaded size, and names the brush with that size', () => {
      useInteractionStore.setState({ paintSize: { width: 2, depth: 3 } });
      render(<ActiveLayerPanel />);

      fireEvent.click(screen.getByRole('button', { name: 'Size brush, 2×3' }));

      expect(screen.getByRole('button', { name: 'Deselect paint size: 2×3' })).toHaveFocus();
    });

    it('displays sizes in popover', () => {
      render(<ActiveLayerPanel />);

      fireEvent.click(screen.getByText('Size brush'));

      expect(screen.getByText('1×1')).toBeInTheDocument();
      expect(screen.getByText('2×2')).toBeInTheDocument();
      expect(screen.getByText('6×6')).toBeInTheDocument();
      expect(screen.getByText('1×2')).toBeInTheDocument();
      expect(screen.getByText('2×3')).toBeInTheDocument();
    });

    it('displays squares and rectangles sections in popover', () => {
      render(<ActiveLayerPanel />);

      fireEvent.click(screen.getByText('Size brush'));

      expect(screen.getByText('Squares')).toBeInTheDocument();
      expect(screen.getByText('Rectangles')).toBeInTheDocument();
    });
  });

  describe('paint mode', () => {
    it('toggles paint size when clicking size button in popover', () => {
      render(<ActiveLayerPanel />);

      // Open popover
      fireEvent.click(screen.getByText('Size brush'));
      // Click a size
      fireEvent.click(screen.getByText('2×2'));

      expect(useInteractionStore.getState().paintSize).toEqual({ width: 2, depth: 2 });
    });

    it('shows selected size in toolbar button', () => {
      useInteractionStore.setState({ paintSize: { width: 2, depth: 2 } });

      render(<ActiveLayerPanel />);

      expect(screen.getByText('2×2')).toBeInTheDocument();
    });

    it('shows fill with size when paint size selected', () => {
      useInteractionStore.setState({ paintSize: { width: 2, depth: 2 } });

      render(<ActiveLayerPanel />);

      expect(screen.getByText('Fill with 2×2')).toBeInTheDocument();
    });

    it('shows fill gaps when no paint size selected', () => {
      render(<ActiveLayerPanel />);

      expect(screen.getByText('Fill 80 gaps')).toBeInTheDocument();
      expect(screen.queryByText(/Fill with/)).not.toBeInTheDocument();
    });

    it('shows the paint-mode status strip when a size is loaded', () => {
      useInteractionStore.setState({ paintSize: { width: 2, depth: 2 } });

      render(<ActiveLayerPanel />);

      expect(screen.getByRole('status')).toHaveTextContent('Painting 2×2');
    });

    it('hides the status strip when no size is loaded', () => {
      render(<ActiveLayerPanel />);

      expect(screen.queryByRole('status')).not.toBeInTheDocument();
    });
  });

  describe('fill operations', () => {
    it('fills layer with selected size', () => {
      useInteractionStore.setState({ paintSize: { width: 2, depth: 2 } });

      render(<ActiveLayerPanel />);
      fireEvent.click(screen.getByText('Fill with 2×2'));

      // Should have added bins (10x8 = 80 cells, 2x2 bins = 20 bins)
      expect(useLayoutStore.getState().layout.bins.length).toBeGreaterThan(0);
    });

    it('places no upright bins while Slanted row is on, and says to drag', () => {
      useInteractionStore.setState({
        paintSize: { width: 2, depth: 2 },
        paintSlant: { angleDeg: 45, side: 'back' },
      });

      render(<ActiveLayerPanel />);
      const fill = screen.getByText('Fill with 2×2').closest('button');
      expect(fill).toBeDisabled();
      expect(
        screen.getByText('Fill places upright bins. Drag on the grid to paint slanted rows.')
      ).toBeVisible();
      if (fill) fireEvent.click(fill);

      expect(useLayoutStore.getState().layout.bins).toHaveLength(0);
    });

    it('clears paint size after filling', () => {
      useInteractionStore.setState({ paintSize: { width: 2, depth: 2 } });

      render(<ActiveLayerPanel />);
      fireEvent.click(screen.getByText('Fill with 2×2'));

      expect(useInteractionStore.getState().paintSize).toBeNull();
    });
  });

  describe('fill gaps', () => {
    it('shows gap count in button', () => {
      render(<ActiveLayerPanel />);

      // 10 * 8 = 80 empty cells
      expect(screen.getByText('Fill 80 gaps')).toBeInTheDocument();
    });

    it.each([
      ['Fill 1 gap', 'Fill 1 empty cell with the largest bins that fit', 1],
      ['Fill 2 gaps', 'Fill 2 empty cells with the largest bins that fit', 2],
    ])('reads "%s" for that many empty cells', (label, title, cells) => {
      const { layout } = useLayoutStore.getState();
      useLayoutStore.setState({
        layout: {
          ...layout,
          drawer: { ...layout.drawer, width: gridUnits(cells), depth: gridUnits(1) },
        },
      });

      render(<ActiveLayerPanel />);

      expect(screen.getByText(label).closest('button')).toHaveAttribute('title', title);
    });

    it('disables fill gaps when no empty cells', () => {
      // Fill the layer completely
      layoutCommands.fillLayer(layerId('layer1'), 2, 2, categoryId('coral'), false);

      render(<ActiveLayerPanel />);

      expect(screen.getByText('No gaps')).toBeInTheDocument();
      expect(screen.getByText('No gaps').closest('button')).toBeDisabled();
    });

    it('fills gaps when button clicked', () => {
      // Add one bin to leave gaps
      layoutCommands.addBin({
        layerId: layerId('layer1'),
        x: gridUnits(0),
        y: gridUnits(0),
        width: gridUnits(2),
        depth: gridUnits(2),
        height: heightUnits(3),
        category: categoryId('coral'),
        label: '',
        notes: '',
      });

      render(<ActiveLayerPanel />);
      fireEvent.click(screen.getByText(/Fill.*gaps/));

      // Should have added more bins
      expect(useLayoutStore.getState().layout.bins.length).toBeGreaterThan(1);
    });
  });

  describe('clear layer', () => {
    it('shows clear button with bin count', () => {
      // Add some bins
      layoutCommands.addBin({
        layerId: layerId('layer1'),
        x: gridUnits(0),
        y: gridUnits(0),
        width: gridUnits(2),
        depth: gridUnits(2),
        height: heightUnits(3),
        category: categoryId('coral'),
        label: '',
        notes: '',
      });
      layoutCommands.addBin({
        layerId: layerId('layer1'),
        x: gridUnits(2),
        y: gridUnits(0),
        width: gridUnits(2),
        depth: gridUnits(2),
        height: heightUnits(3),
        category: categoryId('coral'),
        label: '',
        notes: '',
      });

      render(<ActiveLayerPanel />);

      expect(screen.getByRole('button', { name: 'Clear 2 bins' })).toBeInTheDocument();
    });

    it('shows no Clear button on a layer with no bins', () => {
      render(<ActiveLayerPanel />);

      expect(screen.queryByRole('button', { name: /^Clear/ })).not.toBeInTheDocument();
    });

    it('shows confirmation dialog on clear click', () => {
      layoutCommands.addBin({
        layerId: layerId('layer1'),
        x: gridUnits(0),
        y: gridUnits(0),
        width: gridUnits(2),
        depth: gridUnits(2),
        height: heightUnits(3),
        category: categoryId('coral'),
        label: '',
        notes: '',
      });

      render(<ActiveLayerPanel />);
      fireEvent.click(screen.getByRole('button', { name: 'Clear 1 bin' }));

      expect(screen.getByTestId('confirm-dialog')).toBeInTheDocument();
    });

    it('moves the bins to the stash on confirm', () => {
      layoutCommands.addBin({
        layerId: layerId('layer1'),
        x: gridUnits(0),
        y: gridUnits(0),
        width: gridUnits(2),
        depth: gridUnits(2),
        height: heightUnits(3),
        category: categoryId('coral'),
        label: '',
        notes: '',
      });

      render(<ActiveLayerPanel />);
      fireEvent.click(screen.getByRole('button', { name: 'Clear 1 bin' }));
      fireEvent.click(screen.getByText('Confirm'));

      const { bins } = useLayoutStore.getState().layout;
      expect(bins).toHaveLength(1);
      expect(bins[0]).toMatchObject({ layerId: STAGING_ID, x: 0, y: 0 });
    });
  });

  describe('rotation toggle', () => {
    it('shows wide/tall toggle in popover', () => {
      render(<ActiveLayerPanel />);

      // Open popover
      fireEvent.click(screen.getByText('Size brush'));

      expect(screen.getByText('Wide')).toBeInTheDocument();
    });

    it('toggles rectangle orientation', () => {
      render(<ActiveLayerPanel />);

      // Open popover
      fireEvent.click(screen.getByText('Size brush'));

      // Click to rotate
      fireEvent.click(screen.getByText('Wide'));

      expect(screen.getByText('Tall')).toBeInTheDocument();
    });
  });

  describe('shift+click to stash', () => {
    it('adds bin to stash on shift+click in popover', () => {
      render(<ActiveLayerPanel />);

      // Open popover
      fireEvent.click(screen.getByText('Size brush'));

      // Shift+click on 2×2
      const button = screen.getByText('2×2').closest('button')!;
      fireEvent.click(button, { shiftKey: true });

      const bins = useLayoutStore.getState().layout.bins;
      expect(bins).toHaveLength(1);
      expect(bins[0].layerId).toBe(STAGING_ID);
      expect(bins[0].width).toBe(2);
      expect(bins[0].depth).toBe(2);
    });
  });
});
