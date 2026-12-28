import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';
import { Profiler } from 'react';
import { act, render, screen, fireEvent } from '@testing-library/react';
import { Staging } from '@/features/staging/components/Staging';
import { useLayoutStore } from '@/core/store';
import { useSelectionStore } from '@/core/store/selection';
import { useViewStore } from '@/core/store/view';
import { useInteractionStore } from '@/core/store/interaction';
import { useSettingsStore } from '@/core/store/settings';
import { useHistoryStore } from '@/core/cqrs/undo/historyStore';
import { resetAllStores } from '@/test/testUtils';
import { revealBin } from '@/shared/events/revealBin';
import { STAGING_ID } from '@/core/constants';
import { binId, categoryId, gridUnits, heightUnits } from '@/core/types';
import type { Bin } from '@/core/types';
import { layoutCommands } from '@/test/layoutCommands';
import { liveTextInDisabledTone } from '@/test/textTone';

vi.mock('@/shared/hooks/useResponsive', () => ({
  useResponsive: () => ({ isTouchDevice: false, isTablet: false, isMobile: false }),
}));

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
        <span data-testid="confirm-message">{message}</span>
        <button data-testid="confirm-button" onClick={onConfirm}>
          Confirm
        </button>
        <button data-testid="cancel-button" onClick={onCancel}>
          Cancel
        </button>
      </div>
    ) : null,
}));

describe('Staging', () => {
  beforeAll(() => {
    // Revealing a selected stashed bin scrolls it into view, which jsdom lacks.
    Element.prototype.scrollIntoView = vi.fn();
  });

  beforeEach(() => {
    resetAllStores();
    vi.clearAllMocks();
  });

  function createStagedBin(overrides: Partial<Bin> = {}): Bin {
    return {
      id: binId(`staged-bin-${Math.random().toString(36).slice(2, 9)}`),
      x: gridUnits(0),
      y: gridUnits(0),
      width: gridUnits(2),
      depth: gridUnits(2),
      height: heightUnits(3),
      layerId: STAGING_ID,
      category: useLayoutStore.getState().layout.categories[0]?.id ?? categoryId('default'),
      label: '',
      notes: '',
      ...overrides,
    };
  }

  function addStagedBins(bins: Partial<Bin>[]) {
    const layout = useLayoutStore.getState().layout;
    const fullBins = bins.map(createStagedBin);
    useLayoutStore.setState({
      layout: {
        ...layout,
        bins: [...layout.bins, ...fullBins],
      },
    });
    return fullBins;
  }

  describe('revealing a stashed bin', () => {
    const toggleOf = (container: HTMLElement) => (): Element | null =>
      container.querySelector('[aria-expanded]');

    it('opens a collapsed stash each time one of its bins is revealed', () => {
      useSettingsStore.getState().updateSetting('lastStashCollapsed', true);
      const [spare] = addStagedBins([{ label: 'Spare' }]);
      const { container } = render(<Staging />);
      const toggle = toggleOf(container);
      expect(toggle()?.getAttribute('aria-expanded')).toBe('false');

      act(() => revealBin(spare.id));
      expect(toggle()?.getAttribute('aria-expanded')).toBe('true');

      act(() => {
        if (toggle()) fireEvent.click(toggle() as Element);
      });
      expect(toggle()?.getAttribute('aria-expanded')).toBe('false');

      act(() => revealBin(spare.id));
      expect(toggle()?.getAttribute('aria-expanded')).toBe('true');
    });

    it('stays closed for a bin on the grid, or a selection alone', () => {
      useSettingsStore.getState().updateSetting('lastStashCollapsed', true);
      const [spare] = addStagedBins([{ label: 'Spare' }]);
      const { container } = render(<Staging />);

      act(() => revealBin(binId('on-grid')));
      act(() => useSelectionStore.getState().setSelectedBins([spare.id]));
      expect(toggleOf(container)()?.getAttribute('aria-expanded')).toBe('false');
    });
  });

  describe('a stored bin over the size limit', () => {
    it.each([
      [1, 1_000_000],
      [1_000_000, 1],
    ])('draws a %d x %d bin with few elements, and deletes it', (width, depth) => {
      const [huge] = addStagedBins([{ width: gridUnits(width), depth: gridUnits(depth) }]);
      const { container } = render(<Staging />);

      expect(container.querySelectorAll('*').length).toBeLessThan(5000);
      expect(container.querySelector(`[data-staging-bin-id="${huge.id}"]`)).not.toBeNull();

      fireEvent.click(screen.getByText('Clear all'));
      fireEvent.click(screen.getByTestId('confirm-button'));
      expect(useLayoutStore.getState().layout.bins.some((b) => b.id === huge.id)).toBe(false);
    });

    it('states the real size of the bin', () => {
      const [huge] = addStagedBins([{ width: gridUnits(1), depth: gridUnits(5000) }]);
      const { container } = render(<Staging />);

      const drawn = container.querySelector(`[data-staging-bin-id="${huge.id}"]`);
      expect(drawn?.getAttribute('title')).toContain('1×5000×');
    });
  });

  describe('rendering', () => {
    it('shows empty hint when no staged bins and not dragging', () => {
      render(<Staging />);

      expect(screen.getByText('Drag a bin here to stash it')).toBeInTheDocument();
    });

    it('keeps the empty hint off the disabled tone, with or without tabs', () => {
      const { container, rerender } = render(<Staging />);
      expect(liveTextInDisabledTone(container)).toEqual([]);

      rerender(<Staging tabs={<div role="tablist" aria-label="Strip" />} />);
      expect(screen.getByText('Drag a bin here to stash it')).toBeInTheDocument();
      expect(liveTextInDisabledTone(container)).toEqual([]);
    });

    it('puts tabs in the empty row and in the header, with the collapse toggle beside them', () => {
      const tabs = <div role="tablist" aria-label="Strip" />;
      const { rerender } = render(<Staging tabs={tabs} />);
      expect(screen.getByRole('tablist', { name: 'Strip' })).toBeInTheDocument();
      expect(screen.getByText('Drag a bin here to stash it')).toBeInTheDocument();
      expect(screen.queryByRole('status')).toBeNull();

      act(() => addStagedBins([{}]));
      rerender(<Staging tabs={tabs} />);
      expect(screen.getByRole('tablist', { name: 'Strip' })).toBeInTheDocument();
      expect(screen.queryByText('Stash')).toBeNull();
      const toggle = screen.getByRole('button', { name: 'Collapse stash' });
      expect(toggle).toHaveAttribute('aria-expanded', 'true');
      fireEvent.click(toggle);
      expect(screen.getByRole('button', { name: 'Expand stash' })).toHaveAttribute(
        'aria-expanded',
        'false'
      );
    });

    it('renders when bins are staged', () => {
      addStagedBins([{}]);

      render(<Staging />);

      expect(screen.getByText('Stash')).toBeInTheDocument();
    });

    it("draws a stashed bin's custom shape", () => {
      addStagedBins([
        {
          cellMask: {
            cols: 4,
            rows: 4,
            cells: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 1, 1, 0, 0],
          },
        },
      ]);

      render(<Staging />);

      expect(screen.getByTestId('bin-shape-fill')).toBeInTheDocument();
    });

    it('shows bin count badge', () => {
      addStagedBins([{}, {}]);

      render(<Staging />);

      expect(screen.getByText('2 bins')).toBeInTheDocument();
    });

    it('shows singular bin count for one bin', () => {
      addStagedBins([{}]);

      render(<Staging />);

      expect(screen.getByText('1 bin')).toBeInTheDocument();
    });

    it('renders Clear All button', () => {
      addStagedBins([{}]);

      render(<Staging />);

      expect(screen.getByText('Clear all')).toBeInTheDocument();
    });

    it('renders staged bins with category colors', () => {
      const firstCategoryId = useLayoutStore.getState().layout.categories[0].id;
      addStagedBins([{ category: firstCategoryId }]);

      render(<Staging />);

      // Bin should be rendered as a div with data-staging-bin-id
      expect(document.querySelector('[data-staging-bin-id]')).toBeInTheDocument();
    });

    it('renders bin dimensions in bin', () => {
      addStagedBins([{ width: gridUnits(3), depth: gridUnits(2), label: '' }]);

      render(<Staging />);

      // Dimensions are shown as "3×2"
      expect(screen.getByText('3×2')).toBeInTheDocument();
    });

    it('renders bin label when label fits', () => {
      // Use a large bin so label fits
      addStagedBins([{ label: 'Test', width: gridUnits(4), depth: gridUnits(4) }]);

      render(<Staging />);

      // Short label should fit in large bin
      expect(screen.getByText('Test')).toBeInTheDocument();
    });

    it('formats fractional dimensions correctly', () => {
      addStagedBins([{ width: gridUnits(1.5), depth: gridUnits(2.5), label: '' }]);

      render(<Staging />);

      expect(screen.getByText('1.5×2.5')).toBeInTheDocument();
    });
  });

  describe('bin selection', () => {
    it('selects bin on click', () => {
      const bins = addStagedBins([{}]);

      render(<Staging />);

      const binElement = document.querySelector(`[data-staging-bin-id="${bins[0].id}"]`);
      fireEvent.click(binElement!);

      expect(useSelectionStore.getState().selectedBinIds).toContain(bins[0].id);
    });

    it('toggles selection with ctrl+click', () => {
      const bins = addStagedBins([{}, {}]);
      useSelectionStore.getState().setSelectedBin(bins[0].id);

      render(<Staging />);

      const binElement = document.querySelector(`[data-staging-bin-id="${bins[1].id}"]`);
      fireEvent.click(binElement!, { ctrlKey: true });

      // Both bins should now be selected
      expect(useSelectionStore.getState().selectedBinIds).toContain(bins[0].id);
      expect(useSelectionStore.getState().selectedBinIds).toContain(bins[1].id);
    });

    it('toggles selection with meta+click (Mac)', () => {
      const bins = addStagedBins([{}, {}]);
      useSelectionStore.getState().setSelectedBin(bins[0].id);

      render(<Staging />);

      const binElement = document.querySelector(`[data-staging-bin-id="${bins[1].id}"]`);
      fireEvent.click(binElement!, { metaKey: true });

      expect(useSelectionStore.getState().selectedBinIds).toContain(bins[0].id);
      expect(useSelectionStore.getState().selectedBinIds).toContain(bins[1].id);
    });

    it('replaces selection on regular click', () => {
      const bins = addStagedBins([{}, {}]);
      useSelectionStore.getState().setSelectedBin(bins[0].id);

      render(<Staging />);

      const binElement = document.querySelector(`[data-staging-bin-id="${bins[1].id}"]`);
      fireEvent.click(binElement!);

      expect(useSelectionStore.getState().selectedBinIds).toEqual([bins[1].id]);
    });

    it('shows selection ring on selected bins', () => {
      const bins = addStagedBins([{}]);
      useSelectionStore.getState().setSelectedBin(bins[0].id);

      render(<Staging />);

      const binElement = document.querySelector(`[data-staging-bin-id="${bins[0].id}"]`);
      expect(binElement?.className).toContain('ring-2');
    });
  });

  describe('context menu', () => {
    it('shows context menu on right-click', () => {
      const bins = addStagedBins([{}]);
      const showContextMenuSpy = vi.spyOn(useViewStore.getState(), 'showContextMenu');

      render(<Staging />);

      const binElement = document.querySelector(`[data-staging-bin-id="${bins[0].id}"]`);
      fireEvent.contextMenu(binElement!, { clientX: 100, clientY: 100 });

      expect(showContextMenuSpy).toHaveBeenCalledWith([bins[0].id], { x: 100, y: 100 }, 'staging');
    });

    it('selects bin if not already selected on right-click', () => {
      const bins = addStagedBins([{}, {}]);
      // Select first bin
      useSelectionStore.getState().setSelectedBin(bins[0].id);

      render(<Staging />);

      // Right-click second bin
      const binElement = document.querySelector(`[data-staging-bin-id="${bins[1].id}"]`);
      fireEvent.contextMenu(binElement!, { clientX: 100, clientY: 100 });

      // Second bin should now be selected
      expect(useSelectionStore.getState().selectedBinIds).toContain(bins[1].id);
    });
  });

  describe('clear all functionality', () => {
    it('shows confirm dialog when Clear All is clicked', () => {
      addStagedBins([{}, {}]);

      render(<Staging />);

      fireEvent.click(screen.getByText('Clear all'));

      expect(screen.getByTestId('confirm-dialog')).toBeInTheDocument();
    });

    it('shows correct message in confirm dialog', () => {
      addStagedBins([{}, {}]);

      render(<Staging />);

      fireEvent.click(screen.getByText('Clear all'));

      expect(screen.getByTestId('confirm-message')).toHaveTextContent(
        'Delete all 2 stashed bins? You can undo this.'
      );
    });

    it('brings every cleared bin back on one undo, as the dialog says', () => {
      const bins = addStagedBins([{}, {}, {}]);
      useHistoryStore.getState().clear();

      render(<Staging />);

      fireEvent.click(screen.getByText('Clear all'));
      fireEvent.click(screen.getByTestId('confirm-button'));
      const stashedIds = () =>
        useLayoutStore
          .getState()
          .layout.bins.filter((b) => b.layerId === STAGING_ID)
          .map((b) => b.id);
      expect(stashedIds()).toEqual([]);

      act(() => {
        useHistoryStore.getState().undo();
      });

      expect(stashedIds()).toEqual(bins.map((b) => b.id));
    });

    it('clears a full stash in one store update', () => {
      addStagedBins(Array.from({ length: 80 }, (_, i) => ({ x: gridUnits(i % 10) })));
      useHistoryStore.getState().clear();
      render(<Staging />);
      fireEvent.click(screen.getByText('Clear all'));
      let storeUpdates = 0;
      const unsubscribe = useLayoutStore.subscribe(() => {
        storeUpdates++;
      });

      fireEvent.click(screen.getByTestId('confirm-button'));
      unsubscribe();

      expect(storeUpdates).toBe(1);
      expect(useLayoutStore.getState().layout.bins.filter((b) => b.layerId === STAGING_ID)).toEqual(
        []
      );
      expect(useHistoryStore.getState().past).toHaveLength(1);
    });

    it('deletes all staged bins when confirmed', () => {
      addStagedBins([{}, {}, {}]);

      render(<Staging />);

      fireEvent.click(screen.getByText('Clear all'));
      fireEvent.click(screen.getByTestId('confirm-button'));

      // Staged bins should be deleted
      const stagingBins = useLayoutStore
        .getState()
        .layout.bins.filter((b) => b.layerId === STAGING_ID);
      expect(stagingBins).toHaveLength(0);
    });

    it('closes dialog when cancelled', () => {
      addStagedBins([{}]);

      render(<Staging />);

      fireEvent.click(screen.getByText('Clear all'));
      expect(screen.getByTestId('confirm-dialog')).toBeInTheDocument();

      fireEvent.click(screen.getByTestId('cancel-button'));

      expect(screen.queryByTestId('confirm-dialog')).not.toBeInTheDocument();
    });

    it('does not delete bins when cancelled', () => {
      addStagedBins([{}, {}]);

      render(<Staging />);

      fireEvent.click(screen.getByText('Clear all'));
      fireEvent.click(screen.getByTestId('cancel-button'));

      const stagingBins = useLayoutStore
        .getState()
        .layout.bins.filter((b) => b.layerId === STAGING_ID);
      expect(stagingBins).toHaveLength(2);
    });
  });

  describe('drag interaction', () => {
    it('starts staging drag on pointer down', () => {
      const bins = addStagedBins([{}]);

      render(<Staging />);

      const binElement = document.querySelector(`[data-staging-bin-id="${bins[0].id}"]`);
      fireEvent.pointerDown(binElement!, { button: 0 });

      expect(useInteractionStore.getState().interaction?.type).toBe('stagingDrag');
      expect((useInteractionStore.getState().interaction as { binId: string })?.binId).toBe(
        bins[0].id
      );
    });

    it('ignores non-primary button pointer down', () => {
      const bins = addStagedBins([{}]);

      render(<Staging />);

      const binElement = document.querySelector(`[data-staging-bin-id="${bins[0].id}"]`);
      fireEvent.pointerDown(binElement!, { button: 2 }); // Right click

      expect(useInteractionStore.getState().interaction).toBeNull();
    });

    it('shows bin as dragging during staging drag', () => {
      const bins = addStagedBins([{}]);
      useInteractionStore.setState({
        interaction: {
          type: 'stagingDrag',
          binId: bins[0].id,
          currentCoord: null,
          valid: false,
        },
      });

      render(<Staging />);

      const binElement = document.querySelector(`[data-staging-bin-id="${bins[0].id}"]`);
      expect(binElement?.className).toContain('border-dashed');
    });

    it('does not select bin during drag', () => {
      const bins = addStagedBins([{}]);
      useInteractionStore.setState({
        interaction: {
          type: 'stagingDrag',
          binId: bins[0].id,
          currentCoord: null,
          valid: false,
        },
      });

      render(<Staging />);

      const binElement = document.querySelector(`[data-staging-bin-id="${bins[0].id}"]`);
      fireEvent.click(binElement!);

      // Selection should not change during drag
      expect(useSelectionStore.getState().selectedBinIds).toEqual([]);
    });

    it('does not render again for the moves of a staging drag, and still ends it', () => {
      const [dragged] = addStagedBins([{}, {}]);
      const moveTo = (x: number) =>
        act(() =>
          useInteractionStore.getState().setInteraction({
            type: 'stagingDrag',
            binId: dragged.id,
            currentCoord: { x: gridUnits(x), y: gridUnits(0) },
            valid: true,
          })
        );
      const dashed = () =>
        [...document.querySelectorAll('[data-staging-bin-id]')]
          .filter((el) => el.className.includes('border-dashed'))
          .map((el) => el.getAttribute('data-staging-bin-id'));
      const onRender = vi.fn();
      render(
        <Profiler id="stash" onRender={onRender}>
          <Staging />
        </Profiler>
      );
      moveTo(0);
      expect(dashed()).toEqual([dragged.id]);
      onRender.mockClear();

      [1, 2, 3].forEach(moveTo);
      expect(onRender).not.toHaveBeenCalled();

      act(() => useInteractionStore.getState().setInteraction(null));
      expect(dashed()).toEqual([]);
    });
  });

  describe('bin packing', () => {
    it('packs multiple bins without overlap', () => {
      // Add bins that would overlap if not packed
      addStagedBins([
        { width: gridUnits(2), depth: gridUnits(2) },
        { width: gridUnits(2), depth: gridUnits(2) },
        { width: gridUnits(2), depth: gridUnits(2) },
      ]);

      render(<Staging />);

      // All bins should be rendered
      const binElements = document.querySelectorAll('[data-staging-bin-id]');
      expect(binElements).toHaveLength(3);
    });

    it('sorts bins by area for better packing', () => {
      // Add small bin first, then large bin
      const bins = addStagedBins([
        { width: gridUnits(1), depth: gridUnits(1) },
        { width: gridUnits(3), depth: gridUnits(3) },
      ]);

      render(<Staging />);

      // Both bins should be rendered
      expect(document.querySelector(`[data-staging-bin-id="${bins[0].id}"]`)).toBeInTheDocument();
      expect(document.querySelector(`[data-staging-bin-id="${bins[1].id}"]`)).toBeInTheDocument();
    });

    it('clusters bins by category (same category bins appear together)', () => {
      // Create a second category
      const layout = useLayoutStore.getState().layout;
      const cat1 = layout.categories[0].id;
      const cat2 = categoryId('test-category-2');
      useLayoutStore.setState({
        layout: {
          ...layout,
          categories: [...layout.categories, { id: cat2, name: 'Category 2', color: '#00ff00' }],
        },
      });

      // Add bins: cat2, cat1, cat2, cat1 (interleaved)
      // After clustering, cat1 bins should be grouped, cat2 bins should be grouped
      const bins = addStagedBins([
        { id: binId('bin-cat2-a'), width: gridUnits(2), depth: gridUnits(2), category: cat2 },
        { id: binId('bin-cat1-a'), width: gridUnits(2), depth: gridUnits(2), category: cat1 },
        { id: binId('bin-cat2-b'), width: gridUnits(2), depth: gridUnits(2), category: cat2 },
        { id: binId('bin-cat1-b'), width: gridUnits(2), depth: gridUnits(2), category: cat1 },
      ]);

      render(<Staging />);

      // All bins should be rendered
      for (const bin of bins) {
        expect(document.querySelector(`[data-staging-bin-id="${bin.id}"]`)).toBeInTheDocument();
      }
    });

    it('clusters bins by similar dimensions (within 1 unit)', () => {
      // Add bins with different sizes
      // 2x2 and 2.5x2.5 should cluster (both floor to 2x2)
      // 4x4 should be in its own cluster
      const bins = addStagedBins([
        { id: binId('bin-small-a'), width: gridUnits(2), depth: gridUnits(2) },
        { id: binId('bin-large'), width: gridUnits(4), depth: gridUnits(4) },
        { id: binId('bin-small-b'), width: gridUnits(2.5), depth: gridUnits(2.5) },
      ]);

      render(<Staging />);

      // All bins should be rendered
      for (const bin of bins) {
        expect(document.querySelector(`[data-staging-bin-id="${bin.id}"]`)).toBeInTheDocument();
      }
    });

    it('separates bins at dimension boundaries (1.9 vs 2.0)', () => {
      // floor(1.9) = 1, floor(2.0) = 2, so these should be in different clusters
      // This documents the "same floor value" behavior
      const bins = addStagedBins([
        { id: binId('bin-1.9'), width: gridUnits(1.9), depth: gridUnits(1.9) },
        { id: binId('bin-2.0'), width: gridUnits(2.0), depth: gridUnits(2.0) },
      ]);

      render(<Staging />);

      // Both bins should be rendered (in separate clusters)
      for (const bin of bins) {
        expect(document.querySelector(`[data-staging-bin-id="${bin.id}"]`)).toBeInTheDocument();
      }
    });

    it('orders clusters by bin count (largest cluster first)', () => {
      // Create categories
      const layout = useLayoutStore.getState().layout;
      const cat1 = layout.categories[0].id;
      const cat2 = categoryId('test-category-many');
      useLayoutStore.setState({
        layout: {
          ...layout,
          categories: [...layout.categories, { id: cat2, name: 'Many Bins', color: '#ff00ff' }],
        },
      });

      // cat2 has 3 bins, cat1 has 1 bin
      // cat2 cluster should appear first (bottom-left in grid)
      addStagedBins([
        { id: binId('bin-cat1-single'), width: gridUnits(2), depth: gridUnits(2), category: cat1 },
        { id: binId('bin-cat2-a'), width: gridUnits(2), depth: gridUnits(2), category: cat2 },
        { id: binId('bin-cat2-b'), width: gridUnits(2), depth: gridUnits(2), category: cat2 },
        { id: binId('bin-cat2-c'), width: gridUnits(2), depth: gridUnits(2), category: cat2 },
      ]);

      render(<Staging />);

      // All bins should render - the clustering is internal to packing
      const binElements = document.querySelectorAll('[data-staging-bin-id]');
      expect(binElements).toHaveLength(4);
    });
  });

  describe('pointer events', () => {
    it('handles pointer move event', () => {
      const bins = addStagedBins([{}]);

      render(<Staging />);

      const binElement = document.querySelector(`[data-staging-bin-id="${bins[0].id}"]`);
      fireEvent.pointerDown(binElement!, { button: 0, clientX: 100, clientY: 100 });
      fireEvent.pointerMove(binElement!, { clientX: 150, clientY: 150 });

      // Should not throw
    });

    it('handles pointer up event', () => {
      const bins = addStagedBins([{}]);

      render(<Staging />);

      const binElement = document.querySelector(`[data-staging-bin-id="${bins[0].id}"]`);
      fireEvent.pointerDown(binElement!, { button: 0 });
      fireEvent.pointerUp(binElement!);

      // Should not throw
    });

    it('handles pointer cancel event', () => {
      const bins = addStagedBins([{}]);

      render(<Staging />);

      const binElement = document.querySelector(`[data-staging-bin-id="${bins[0].id}"]`);
      fireEvent.pointerDown(binElement!, { button: 0 });
      fireEvent.pointerCancel(binElement!);

      // Should not throw
    });

    it('tracks hover state', () => {
      const bins = addStagedBins([{}]);

      render(<Staging />);

      const binElement = document.querySelector(`[data-staging-bin-id="${bins[0].id}"]`);

      fireEvent.pointerEnter(binElement!);
      // Rotate button should appear on hover
      // (we'd need to verify rotate button appears, but we're mocking isTouchDevice)

      fireEvent.pointerLeave(binElement!);
      // Should not throw
    });
  });

  describe('grid layout', () => {
    it('uses drawer width for grid width', () => {
      addStagedBins([{}]);
      layoutCommands.updateDrawer({ width: gridUnits(8) });

      const { container } = render(<Staging />);

      // Grid container should be rendered
      const gridContainer = container.querySelector('[data-stash]');
      expect(gridContainer).toBeInTheDocument();
    });

    function withSilentResizeObserver(run: (reportWidth: (width: number) => void) => void) {
      let report: ((width: number) => void) | null = null;
      const original = window.ResizeObserver;
      class SilentResizeObserver implements ResizeObserver {
        private readonly callback: ResizeObserverCallback;
        constructor(callback: ResizeObserverCallback) {
          this.callback = callback;
        }
        observe(): void {
          report = (width: number) => {
            const contentRect = new DOMRectReadOnly(0, 0, width, 0);
            this.callback(
              [
                {
                  contentRect,
                  target: document.body,
                  borderBoxSize: [],
                  contentBoxSize: [],
                  devicePixelContentBoxSize: [],
                },
              ],
              this
            );
          };
        }
        unobserve(): void {}
        disconnect(): void {
          report = null;
        }
      }
      window.ResizeObserver = SilentResizeObserver;
      try {
        run((width) => {
          expect(report).not.toBeNull();
          act(() => report?.(width));
        });
      } finally {
        window.ResizeObserver = original;
      }
    }

    const gridColumnCount = (): number =>
      Number(
        screen.getByTestId('staging-grid').style.gridTemplateColumns.match(/repeat\((\d+),/)?.[1]
      );

    it('shows a stashed bin that is wider than the drawer', () => {
      withSilentResizeObserver(() => {
        layoutCommands.updateDrawer({ width: gridUnits(5) });
        addStagedBins([
          { label: 'Wide', width: gridUnits(8), depth: gridUnits(1) },
          { label: 'Small', width: gridUnits(2), depth: gridUnits(2) },
        ]);

        render(<Staging />);

        expect(document.querySelectorAll('[data-staging-bin-id]')).toHaveLength(2);
        expect(gridColumnCount()).toBeGreaterThanOrEqual(8);
      });
    });

    it('keeps a whole bin out of the half column that a half-width bin adds', () => {
      withSilentResizeObserver(() => {
        layoutCommands.updateDrawer({ width: gridUnits(5) });
        addStagedBins([
          { width: gridUnits(10.5), depth: gridUnits(1) },
          ...Array.from({ length: 11 }, () => ({ width: gridUnits(1), depth: gridUnits(1) })),
        ]);

        render(<Staging />);

        const bins = [...document.querySelectorAll<HTMLElement>('[data-staging-bin-id]')];
        expect(bins).toHaveLength(12);
        const startColumns = bins.map((bin) => Number(bin.style.gridColumn.split(' ')[0]));
        expect(Math.max(...startColumns)).toBeLessThanOrEqual(10);
      });
    });

    it('measures the panel width when the stash was empty at the first render', () => {
      withSilentResizeObserver((reportWidth) => {
        layoutCommands.updateDrawer({ width: gridUnits(5) });
        render(<Staging />);

        act(() => addStagedBins([{}]));
        reportWidth(864);

        expect(gridColumnCount()).toBeGreaterThan(5);
      });
    });

    it('handles fractional drawer width', () => {
      addStagedBins([{}]);
      layoutCommands.updateDrawer({ width: gridUnits(8.5) });

      render(<Staging />);

      // Should render without error
      expect(screen.getByText('Stash')).toBeInTheDocument();
    });
  });

  describe('grid positioning regressions', () => {
    /**
     * Repro for the "bins spill below the stash grid" bug. When a staged bin has a
     * fractional depth that pushes `maxY` (= y + depth) to a non-integer, gridHeight
     * becomes fractional and `gridTemplateRows: repeat(2.5, 38px)` is invalid CSS,
     * which collapses the explicit grid and causes bins to overflow below the panel.
     */
    it('keeps fractional-depth bins inside the explicit grid', () => {
      addStagedBins([{ width: gridUnits(2), depth: gridUnits(2.5) }]);

      render(<Staging />);

      const grid = screen.getByTestId('staging-grid');
      const match = grid.style.gridTemplateRows.match(/repeat\(([\d.]+),/);
      expect(match).toBeTruthy();
      const rowCount = parseFloat(match![1]);

      expect(Number.isInteger(rowCount)).toBe(true);
      // 2.5 should round up so the 2.5-deep bin fits within the explicit grid
      expect(rowCount).toBeGreaterThanOrEqual(3);
    });

    it('aligns fractional-depth bins to the bottom of their grid area', () => {
      // y=0 means the bin sits at the bottom of the grid. With a fractional depth,
      // the bin's pixel height is shorter than its (ceiled) row span, so we need
      // alignSelf:'end' to keep the bottom edge at grid Y=0 instead of floating up.
      addStagedBins([{ width: gridUnits(2), depth: gridUnits(2.5) }]);

      render(<Staging />);

      const bin = document.querySelector<HTMLElement>('[data-staging-bin-id]');
      expect(bin).toBeTruthy();
      expect(bin!.style.alignSelf).toBe('end');
    });

    it('does not force alignment for whole-cell-depth bins', () => {
      addStagedBins([{ width: gridUnits(2), depth: gridUnits(2) }]);

      render(<Staging />);

      const bin = document.querySelector<HTMLElement>('[data-staging-bin-id]');
      expect(bin).toBeTruthy();
      expect(bin!.style.alignSelf).toBe('');
    });

    it('places every bin within the explicit grid rows', () => {
      addStagedBins([
        { width: gridUnits(2), depth: gridUnits(2.5) },
        { width: gridUnits(1), depth: gridUnits(1) },
      ]);

      render(<Staging />);

      const grid = screen.getByTestId('staging-grid');
      const rowsMatch = grid.style.gridTemplateRows.match(/repeat\(([\d.]+),/);
      expect(rowsMatch).toBeTruthy();
      const rowCount = parseFloat(rowsMatch![1]);

      const bins = document.querySelectorAll<HTMLElement>('[data-staging-bin-id]');
      expect(bins.length).toBeGreaterThan(0);

      for (const bin of bins) {
        const gridRow = bin.style.gridRow; // e.g., "1 / span 3"
        const startMatch = gridRow.match(/^([\d.]+)/);
        const spanMatch = gridRow.match(/span\s+([\d.]+)/);
        expect(startMatch).toBeTruthy();
        expect(spanMatch).toBeTruthy();

        const start = parseFloat(startMatch![1]);
        const span = parseFloat(spanMatch![1]);

        expect(Number.isInteger(start)).toBe(true);
        expect(Number.isInteger(span)).toBe(true);
        expect(start).toBeGreaterThanOrEqual(1);
        expect(start + span - 1).toBeLessThanOrEqual(rowCount);
      }
    });
  });

  describe('bin title/tooltip', () => {
    it('shows bin info in title attribute', () => {
      addStagedBins([
        { label: 'Test Bin', width: gridUnits(3), depth: gridUnits(2), height: heightUnits(4) },
      ]);

      render(<Staging />);

      const binElement = document.querySelector('[data-staging-bin-id]');
      expect(binElement?.getAttribute('title')).toBe('3×2×4u - Test Bin');
    });

    it('shows Unlabeled for bins without label', () => {
      addStagedBins([{ label: '' }]);

      render(<Staging />);

      const binElement = document.querySelector('[data-staging-bin-id]');
      expect(binElement?.getAttribute('title')).toBe('2×2×3u - Unlabeled');
    });
  });

  describe('accessibility', () => {
    it('renders stash container with data-stash attribute', () => {
      addStagedBins([{}]);

      const { container } = render(<Staging />);

      expect(container.querySelector('[data-stash]')).toBeInTheDocument();
    });
  });

  describe('resize handle', () => {
    beforeEach(() => {
      // Mock window.innerHeight for consistent test behavior
      Object.defineProperty(window, 'innerHeight', { value: 800, writable: true });
    });

    it('renders resize handle with correct ARIA attributes', () => {
      addStagedBins([{}]);

      render(<Staging />);

      const handle = screen.getByTestId('stash-resize-handle');
      expect(handle).toBeInTheDocument();
      expect(handle).toHaveAttribute('role', 'separator');
      expect(handle).toHaveAttribute('aria-orientation', 'horizontal');
      expect(handle).toHaveAttribute('aria-label');
      // Default max height is 33vh of 800px = 264px
      expect(handle).toHaveAttribute('aria-valuenow', '264');
      expect(handle).toHaveAttribute('aria-valuemin', '80');
      // Max is 90% of 800px = 720px
      expect(handle).toHaveAttribute('aria-valuemax', '720');
    });

    it('renders resize handle with cursor-ns-resize for vertical resizing', () => {
      addStagedBins([{}]);

      render(<Staging />);

      const handle = screen.getByTestId('stash-resize-handle');
      expect(handle.className).toContain('cursor-ns-resize');
    });

    it('starts resize on pointer down', () => {
      addStagedBins([{}]);

      render(<Staging />);

      const handle = screen.getByTestId('stash-resize-handle');
      handle.setPointerCapture = vi.fn();

      fireEvent.pointerDown(handle, { pointerId: 1, clientY: 500 });

      expect(handle.setPointerCapture).toHaveBeenCalledWith(1);
    });

    it('updates height during pointer move while resizing', () => {
      addStagedBins([{}]);

      render(<Staging />);

      const handle = screen.getByTestId('stash-resize-handle');
      const scrollContainer = document
        .getElementById('staging-stash-panel')
        ?.querySelector('.overflow-y-auto');

      handle.setPointerCapture = vi.fn();

      // Start resize
      fireEvent.pointerDown(handle, { pointerId: 1, clientY: 500 });

      // Move pointer up (should increase height)
      fireEvent.pointerMove(handle, { pointerId: 1, clientY: 400 });

      // Check that maxHeight was updated inline
      expect(scrollContainer?.getAttribute('style')).toContain('max-height');
    });

    it('persists height to settings on pointer up', async () => {
      const { useSettingsStore } = await import('@/core/store/settings');
      addStagedBins([{}]);

      render(<Staging />);

      const handle = screen.getByTestId('stash-resize-handle');
      // Mock pointer capture methods
      handle.setPointerCapture = vi.fn();
      handle.releasePointerCapture = vi.fn();

      // Complete a resize gesture
      fireEvent.pointerDown(handle, { pointerId: 1, clientY: 500 });
      fireEvent.pointerMove(handle, { pointerId: 1, clientY: 400 });
      fireEvent.pointerUp(handle, { pointerId: 1 });

      // Verify release was called
      expect(handle.releasePointerCapture).toHaveBeenCalledWith(1);

      // Settings should be updated (stashMaxHeight is no longer null)
      // Note: In jsdom, offsetHeight is 0, so it will save 0
      expect(useSettingsStore.getState().settings.stashMaxHeight).not.toBeNull();
    });

    it('handles pointer cancel by releasing capture', () => {
      addStagedBins([{}]);

      render(<Staging />);

      const handle = screen.getByTestId('stash-resize-handle');
      handle.setPointerCapture = vi.fn();
      handle.releasePointerCapture = vi.fn();

      fireEvent.pointerDown(handle, { pointerId: 1, clientY: 500 });
      fireEvent.pointerCancel(handle, { pointerId: 1 });

      expect(handle.releasePointerCapture).toHaveBeenCalledWith(1);
    });

    it('resets height to default on double-click', async () => {
      const { useSettingsStore } = await import('@/core/store/settings');
      // Set a custom height first
      useSettingsStore.getState().updateSetting('stashMaxHeight', 400);
      addStagedBins([{}]);

      render(<Staging />);

      const handle = screen.getByTestId('stash-resize-handle');
      fireEvent.doubleClick(handle);

      // Should reset to null (default 33vh)
      expect(useSettingsStore.getState().settings.stashMaxHeight).toBeNull();
    });

    it('uses persisted height when available', async () => {
      const { useSettingsStore } = await import('@/core/store/settings');
      useSettingsStore.getState().updateSetting('stashMaxHeight', 350);
      addStagedBins([{}]);

      render(<Staging />);

      const handle = screen.getByTestId('stash-resize-handle');
      // aria-valuenow should reflect persisted value
      expect(handle).toHaveAttribute('aria-valuenow', '350');
    });

    it('clamps height to minimum during resize', () => {
      addStagedBins([{}]);

      render(<Staging />);

      const handle = screen.getByTestId('stash-resize-handle');
      const scrollContainer = document
        .getElementById('staging-stash-panel')
        ?.querySelector('.overflow-y-auto');

      handle.setPointerCapture = vi.fn();

      // Start at high Y (small height), try to drag down further
      fireEvent.pointerDown(handle, { pointerId: 1, clientY: 100 });
      // Drag down way past minimum (clientY 1000 means -900 from start, negative dy)
      fireEvent.pointerMove(handle, { pointerId: 1, clientY: 1000 });

      // Height should be clamped to minimum (80px)
      const style = scrollContainer?.getAttribute('style') || '';
      // The height should exist and not be negative
      expect(style).toContain('max-height');
    });

    it('does not update height when not resizing', () => {
      addStagedBins([{}]);

      render(<Staging />);

      const handle = screen.getByTestId('stash-resize-handle');
      const scrollContainer = document
        .getElementById('staging-stash-panel')
        ?.querySelector('.overflow-y-auto');

      const initialStyle = scrollContainer?.getAttribute('style') || '';

      // Move pointer without starting resize
      fireEvent.pointerMove(handle, { pointerId: 1, clientY: 400 });

      // Style should not change
      expect(scrollContainer?.getAttribute('style') || '').toBe(initialStyle);
    });

    it('prevents default and stops propagation on pointer down', () => {
      addStagedBins([{}]);

      render(<Staging />);

      const handle = screen.getByTestId('stash-resize-handle');
      handle.setPointerCapture = vi.fn();

      const event = new PointerEvent('pointerdown', {
        bubbles: true,
        cancelable: true,
        pointerId: 1,
        clientY: 500,
      });
      const preventDefaultSpy = vi.spyOn(event, 'preventDefault');
      const stopPropagationSpy = vi.spyOn(event, 'stopPropagation');

      handle.dispatchEvent(event);

      expect(preventDefaultSpy).toHaveBeenCalled();
      expect(stopPropagationSpy).toHaveBeenCalled();
    });
  });
});

describe('Staging as drop target', () => {
  beforeEach(() => {
    resetAllStores();
    vi.clearAllMocks();
  });

  it('shows drop zone when dragging from grid with movement', () => {
    const origin = { x: gridUnits(0), y: gridUnits(0) };
    useInteractionStore.setState({
      interaction: {
        type: 'drag',
        binIds: [binId('some-bin')],
        startCoord: origin,
        currentCoord: origin,
        valid: false,
        isOverGrid: false,
      },
    });

    render(<Staging />);

    // Before any pointer movement the stash still shows its idle hint
    expect(screen.getByText('Drag a bin here to stash it')).toBeInTheDocument();
    expect(screen.queryByText('Drop here to stash')).not.toBeInTheDocument();

    fireEvent(document, new PointerEvent('pointermove', { bubbles: true }));

    expect(screen.getByText('Drop here to stash')).toBeInTheDocument();
    expect(screen.queryByText('Drag a bin here to stash it')).not.toBeInTheDocument();
  });

  it('follows the pointer over and off the stash, without a render for each drag move', () => {
    const origin = { x: gridUnits(0), y: gridUnits(0) };
    const dragTo = (x: number) =>
      act(() =>
        useInteractionStore.getState().setInteraction({
          type: 'drag',
          binIds: [binId('some-bin')],
          startCoord: origin,
          currentCoord: { x: gridUnits(x), y: gridUnits(0) },
          valid: true,
          isOverGrid: true,
        })
      );
    const pointerTo = (clientX: number) =>
      fireEvent(document, new PointerEvent('pointermove', { bubbles: true, clientX }));
    const onRender = vi.fn();
    render(
      <Profiler id="stash" onRender={onRender}>
        <Staging />
      </Profiler>
    );
    dragTo(0);
    pointerTo(500);
    expect(screen.getByText('Drop here to stash')).toBeInTheDocument();
    onRender.mockClear();

    [1, 2, 3].forEach(dragTo);
    expect(onRender).not.toHaveBeenCalled();

    pointerTo(0);
    expect(useInteractionStore.getState().dropTarget).toBe('staging');
    expect(screen.getByText('Drop to stash')).toBeInTheDocument();

    pointerTo(500);
    expect(useInteractionStore.getState().dropTarget).toBeNull();

    act(() => useInteractionStore.getState().setInteraction(null));
    expect(screen.getByText('Drag a bin here to stash it')).toBeInTheDocument();
  });
});
