import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, act, screen } from '@testing-library/react';
import { DragPreview } from './DragPreview';
import type { Bin, Category, Layout } from '@/core/types';
import { binId, categoryId, gridUnits, heightUnits, layerId, mm } from '@/core/types';

// Mock state - use explicit type instead of importing Interaction
let mockInteractionState: { interaction: { type: string; [key: string]: unknown } | null };
let mockViewState: { zoom: number };
let mockLayoutState: {
  layout: Pick<Layout, 'bins' | 'categories' | 'gridUnitMm' | 'gridUnitMmY'>;
};

vi.mock('@/core/store', () => ({
  useInteractionStore: vi.fn((selector: unknown) => {
    return (selector as (s: typeof mockInteractionState) => unknown)(mockInteractionState);
  }),
  useViewStore: vi.fn((selector: unknown) => {
    return (selector as (s: typeof mockViewState) => unknown)(mockViewState);
  }),
  useLayoutStore: vi.fn((selector: unknown) => {
    return (selector as (s: typeof mockLayoutState) => unknown)(mockLayoutState);
  }),
}));

vi.mock('@/shared/utils', () => ({
  getContrastColor: () => '#000000',
}));

vi.mock('@/shared/hooks', () => ({
  useResponsive: () => ({ viewportWidth: 1024 }),
}));

vi.mock('@/core/constants', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  getBaseCellSize: () => 40,
  DEFAULT_CATEGORY_COLOR: '#808080',
}));

function makeBin(overrides: Partial<Bin> = {}): Bin {
  return {
    id: binId('bin-1'),
    x: gridUnits(0),
    y: gridUnits(0),
    width: gridUnits(2),
    depth: gridUnits(3),
    height: heightUnits(4),
    layerId: layerId('layer-1'),
    category: categoryId('cat-1'),
    label: '',
    notes: '',
    ...overrides,
  };
}

function makeCategory(overrides: Partial<Category> = {}): Category {
  return {
    id: categoryId('cat-1'),
    name: 'Category 1',
    color: '#ff0000',
    ...overrides,
  };
}

// Helper to dispatch pointer event
function dispatchPointerMove(x: number, y: number) {
  const event = new PointerEvent('pointermove', {
    clientX: x,
    clientY: y,
    bubbles: true,
  });
  document.dispatchEvent(event);
}

describe('DragPreview', () => {
  beforeEach(() => {
    mockInteractionState = { interaction: null };
    mockViewState = { zoom: 1 };
    mockLayoutState = { layout: { bins: [], categories: [], gridUnitMm: mm(42) } };
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('no interaction state', () => {
    it('renders nothing when no interaction', () => {
      const { container } = render(<DragPreview />);
      expect(container.firstChild).toBeNull();
    });

    it('renders nothing when interaction is not drag type', () => {
      mockInteractionState.interaction = { type: 'draw', startX: 0, startY: 0 };
      const { container } = render(<DragPreview />);
      expect(container.firstChild).toBeNull();
    });
  });

  describe('drag interaction', () => {
    beforeEach(() => {
      mockLayoutState.layout.bins = [
        makeBin({
          id: binId('bin-1'),
          x: gridUnits(0),
          y: gridUnits(0),
          width: gridUnits(2),
          depth: gridUnits(3),
          category: categoryId('cat-1'),
        }),
      ];
      mockLayoutState.layout.categories = [
        makeCategory({ id: categoryId('cat-1'), color: '#ff0000' }),
      ];
    });

    it('renders nothing when mouse position not set yet', () => {
      mockInteractionState.interaction = { type: 'drag', binIds: ['bin-1'] };
      const { container } = render(<DragPreview />);
      expect(container.firstChild).toBeNull();
    });

    it('renders preview after pointer move', () => {
      mockInteractionState.interaction = { type: 'drag', binIds: ['bin-1'] };
      const { container, rerender } = render(<DragPreview />);

      act(() => {
        dispatchPointerMove(100, 100);
      });

      rerender(<DragPreview />);
      expect(container.firstChild).not.toBeNull();
    });

    it('positions preview at mouse cursor', () => {
      mockInteractionState.interaction = { type: 'drag', binIds: ['bin-1'] };
      const { container, rerender } = render(<DragPreview />);

      act(() => {
        dispatchPointerMove(150, 200);
      });

      rerender(<DragPreview />);
      const preview = container.firstChild as HTMLElement;
      expect(preview.style.left).toContain('px');
      expect(preview.style.top).toContain('px');
    });

    it('uses click offset when provided', () => {
      mockInteractionState.interaction = {
        type: 'drag',
        binIds: ['bin-1'],
        clickOffset: { x: 30, y: 40 },
      };
      const { container, rerender } = render(<DragPreview />);

      act(() => {
        dispatchPointerMove(150, 200);
      });

      rerender(<DragPreview />);
      const preview = container.firstChild as HTMLElement;
      // Should be offset by clickOffset, not centered
      expect(preview).toBeTruthy();
    });

    it('renders bin with correct color', () => {
      mockInteractionState.interaction = { type: 'drag', binIds: ['bin-1'] };
      const { container, rerender } = render(<DragPreview />);

      act(() => {
        dispatchPointerMove(100, 100);
      });

      rerender(<DragPreview />);
      const binElement = container.querySelector('[style*="background"]') as HTMLElement;
      expect(binElement.style.backgroundColor).toBe('rgb(255, 0, 0)');
    });

    it('uses default color when category not found', () => {
      mockLayoutState.layout.bins = [
        makeBin({ id: binId('bin-1'), category: categoryId('nonexistent-category') }),
      ];
      mockInteractionState.interaction = { type: 'drag', binIds: ['bin-1'] };
      const { container, rerender } = render(<DragPreview />);

      act(() => {
        dispatchPointerMove(100, 100);
      });

      rerender(<DragPreview />);
      const binElement = container.querySelector('[style*="background"]') as HTMLElement;
      expect(binElement.style.backgroundColor).toBe('rgb(128, 128, 128)');
    });

    it('draws a custom shape instead of the whole rectangle', () => {
      mockLayoutState.layout.bins = [
        makeBin({
          id: binId('bin-1'),
          width: gridUnits(2),
          depth: gridUnits(2),
          cellMask: { cols: 4, rows: 4, cells: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 1, 1, 0, 0] },
        }),
      ];
      mockInteractionState.interaction = { type: 'drag', binIds: ['bin-1'] };
      const { getByTestId, rerender } = render(<DragPreview />);

      act(() => {
        dispatchPointerMove(100, 100);
      });

      rerender(<DragPreview />);
      const fill = getByTestId('bin-shape-fill');
      expect(fill.style.backgroundColor).toBe('rgb(255, 0, 0)');
      expect(fill.parentElement?.style.backgroundColor).toBe('transparent');
    });

    it('renders bin label when present', () => {
      mockLayoutState.layout.bins = [makeBin({ id: binId('bin-1'), label: 'Test Label' })];
      mockInteractionState.interaction = { type: 'drag', binIds: ['bin-1'] };
      const { getByText, rerender } = render(<DragPreview />);

      act(() => {
        dispatchPointerMove(100, 100);
      });

      rerender(<DragPreview />);
      expect(getByText('Test Label')).toBeTruthy();
    });

    it('does not render label when bin has no label', () => {
      mockLayoutState.layout.bins = [makeBin({ id: binId('bin-1'), label: '' })];
      mockInteractionState.interaction = { type: 'drag', binIds: ['bin-1'] };
      const { container, rerender } = render(<DragPreview />);

      act(() => {
        dispatchPointerMove(100, 100);
      });

      rerender(<DragPreview />);
      const textElements = container.querySelectorAll('.text-center');
      expect(textElements.length).toBe(0);
    });

    it('rotates label for tall bins', () => {
      mockLayoutState.layout.bins = [
        makeBin({ id: binId('bin-1'), width: gridUnits(1), depth: gridUnits(3), label: 'Tall' }),
      ];
      mockInteractionState.interaction = { type: 'drag', binIds: ['bin-1'] };
      const { container, rerender } = render(<DragPreview />);

      act(() => {
        dispatchPointerMove(100, 100);
      });

      rerender(<DragPreview />);
      const labelElement = container.querySelector('.text-center') as HTMLElement;
      expect(labelElement.style.transform).toContain('rotate(-90deg)');
    });

    it('does not rotate label for wide bins', () => {
      mockLayoutState.layout.bins = [
        makeBin({ id: binId('bin-1'), width: gridUnits(3), depth: gridUnits(1), label: 'Wide' }),
      ];
      mockInteractionState.interaction = { type: 'drag', binIds: ['bin-1'] };
      const { container, rerender } = render(<DragPreview />);

      act(() => {
        dispatchPointerMove(100, 100);
      });

      rerender(<DragPreview />);
      const labelElement = container.querySelector('.text-center') as HTMLElement;
      expect(labelElement.style.transform).toBe('none');
    });
  });

  describe('multiple bins drag', () => {
    beforeEach(() => {
      mockLayoutState.layout.bins = [
        makeBin({
          id: binId('bin-1'),
          x: gridUnits(0),
          y: gridUnits(0),
          width: gridUnits(2),
          depth: gridUnits(2),
        }),
        makeBin({
          id: binId('bin-2'),
          x: gridUnits(2),
          y: gridUnits(0),
          width: gridUnits(2),
          depth: gridUnits(2),
        }),
      ];
      mockLayoutState.layout.categories = [makeCategory()];
    });

    it('renders all dragged bins', () => {
      mockInteractionState.interaction = { type: 'drag', binIds: ['bin-1', 'bin-2'] };
      const { container, rerender } = render(<DragPreview />);

      act(() => {
        dispatchPointerMove(100, 100);
      });

      rerender(<DragPreview />);
      const binElements = container.querySelectorAll('.absolute.flex');
      expect(binElements.length).toBe(2);
    });

    it('positions bins relative to each other', () => {
      mockInteractionState.interaction = { type: 'drag', binIds: ['bin-1', 'bin-2'] };
      const { container, rerender } = render(<DragPreview />);

      act(() => {
        dispatchPointerMove(100, 100);
      });

      rerender(<DragPreview />);
      const binElements = container.querySelectorAll<HTMLElement>('.absolute.flex');
      expect(binElements[0].style.left).not.toBe(binElements[1].style.left);
    });

    it('handles bins not in binIds list', () => {
      mockInteractionState.interaction = { type: 'drag', binIds: ['bin-1'] };
      const { container, rerender } = render(<DragPreview />);

      act(() => {
        dispatchPointerMove(100, 100);
      });

      rerender(<DragPreview />);
      const binElements = container.querySelectorAll('.absolute.flex');
      expect(binElements.length).toBe(1);
    });
  });

  describe('staging drag', () => {
    beforeEach(() => {
      mockLayoutState.layout.bins = [
        makeBin({ id: binId('bin-1'), x: gridUnits(0), y: gridUnits(0) }),
      ];
      mockLayoutState.layout.categories = [makeCategory()];
    });

    it('renders preview for staging drag', () => {
      mockInteractionState.interaction = { type: 'stagingDrag', binId: 'bin-1' };
      const { container, rerender } = render(<DragPreview />);

      act(() => {
        dispatchPointerMove(100, 100);
      });

      rerender(<DragPreview />);
      expect(container.firstChild).not.toBeNull();
    });

    it('renders nothing if staging bin not found', () => {
      mockInteractionState.interaction = { type: 'stagingDrag', binId: 'nonexistent' };
      const { container, rerender } = render(<DragPreview />);

      act(() => {
        dispatchPointerMove(100, 100);
      });

      rerender(<DragPreview />);
      expect(container.firstChild).toBeNull();
    });
  });

  // With 40 px cells across, a 21 mm row on a 42 mm grid is 20 px deep.
  describe('grid that is not square', () => {
    beforeEach(() => {
      mockLayoutState.layout.categories = [makeCategory()];
      mockLayoutState.layout.bins = [
        makeBin({ id: binId('back'), y: gridUnits(3), width: gridUnits(2), depth: gridUnits(3) }),
        makeBin({ id: binId('front'), x: gridUnits(2), y: gridUnits(1), depth: gridUnits(1) }),
      ];
    });

    function drag(interaction: { type: string; [key: string]: unknown }) {
      mockInteractionState.interaction = interaction;
      const { container } = render(<DragPreview />);
      act(() => {
        dispatchPointerMove(100, 100);
      });
      const root = container.firstElementChild as HTMLElement;
      const boxes = [...container.querySelectorAll<HTMLElement>('.absolute.flex')].map(
        ({ style: { left, top, width, height } }) => ({ left, top, width, height })
      );
      return { left: root.style.left, top: root.style.top, boxes };
    }

    it('gives each bin the depth it has on the grid', () => {
      mockLayoutState.layout.gridUnitMmY = mm(21);

      const { boxes } = drag({ type: 'drag', binIds: ['back', 'front'] });

      expect(boxes).toEqual([
        { left: '0px', top: '0px', width: '81px', height: '62px' },
        { left: '82px', top: '84px', width: '81px', height: '20px' },
      ]);
    });

    it('keeps the grab point under the pointer', () => {
      mockLayoutState.layout.gridUnitMmY = mm(21);

      const { left, top } = drag({
        type: 'drag',
        binIds: ['back'],
        clickOffset: { x: 30, y: 15 },
      });

      expect({ left, top }).toEqual({ left: '70px', top: '85px' });
    });

    it('holds a bin from the stash by the middle of its back left cell', () => {
      mockLayoutState.layout.gridUnitMmY = mm(21);

      const { left, top, boxes } = drag({ type: 'stagingDrag', binId: 'back' });

      expect({ left, top }).toEqual({ left: '80px', top: '90px' });
      expect(boxes).toEqual([{ left: '0px', top: '0px', width: '81px', height: '62px' }]);
    });

    // A rotated label takes 90% of the drawn depth, as a share of the bin's
    // drawn width, so that it stays between the two ends of the preview.
    it.each([
      { size: [3, 5], pitchY: 21, width: '75%' },
      { size: [2, 4], pitchY: 21, width: '90%' },
      { size: [3, 5], pitchY: 14, width: '48.75%' },
      { size: [3, 5], pitchY: undefined, width: '150%' },
      { size: [2, 4], pitchY: undefined, width: '180%' },
    ])('fits the label of a $size bin at depth pitch $pitchY', ({ size, pitchY, width }) => {
      const [cols, rows] = size;
      mockLayoutState.layout.gridUnitMmY = pitchY === undefined ? undefined : mm(pitchY);
      mockLayoutState.layout.bins = [
        makeBin({
          width: gridUnits(cols),
          depth: gridUnits(rows),
          label: 'Precision screwdrivers',
        }),
      ];

      drag({ type: 'drag', binIds: ['bin-1'] });

      expect(screen.getByText('Precision screwdrivers')).toHaveStyle({ width });
    });

    it('fits the label of a custom shape', () => {
      mockLayoutState.layout.gridUnitMmY = mm(21);
      mockLayoutState.layout.bins = [
        makeBin({
          width: gridUnits(1),
          depth: gridUnits(2),
          label: 'Long screwdriver set',
          cellMask: { cols: 2, rows: 4, cells: [1, 1, 1, 1, 1, 0, 1, 0] },
        }),
      ];

      drag({ type: 'drag', binIds: ['bin-1'] });

      expect(screen.getByTestId('bin-shape-fill')).toBeInTheDocument();
      expect(screen.getByText('Long screwdriver set')).toHaveStyle({ width: '90%' });
    });

    it('draws square cells on a square grid', () => {
      const { left, top, boxes } = drag({ type: 'drag', binIds: ['back', 'front'] });

      expect({ left, top }).toEqual({ left: '80px', top: '80px' });
      expect(boxes).toEqual([
        { left: '0px', top: '0px', width: '81px', height: '122px' },
        { left: '82px', top: '164px', width: '81px', height: '40px' },
      ]);
    });
  });

  describe('zoom handling', () => {
    beforeEach(() => {
      mockLayoutState.layout.bins = [
        makeBin({ id: binId('bin-1'), width: gridUnits(2), depth: gridUnits(2) }),
      ];
      mockLayoutState.layout.categories = [makeCategory()];
      mockInteractionState.interaction = { type: 'drag', binIds: ['bin-1'] };
    });

    it('scales preview with zoom', () => {
      mockViewState.zoom = 1.5;
      const { container, rerender } = render(<DragPreview />);

      act(() => {
        dispatchPointerMove(100, 100);
      });

      rerender(<DragPreview />);
      const binElement = container.querySelector('.absolute.flex') as HTMLElement;
      // Width should be affected by zoom (cellSize * zoom * width)
      expect(binElement.style.width).toBeTruthy();
    });
  });

  describe('event cleanup', () => {
    it('cleans up pointer event listener on unmount', () => {
      const removeEventListenerSpy = vi.spyOn(document, 'removeEventListener');
      mockInteractionState.interaction = { type: 'drag', binIds: ['bin-1'] };
      mockLayoutState.layout.bins = [makeBin({ id: binId('bin-1') })];

      const { unmount } = render(<DragPreview />);
      unmount();

      expect(removeEventListenerSpy).toHaveBeenCalledWith('pointermove', expect.any(Function));
    });

    it('resets mouse position when drag ends', () => {
      mockLayoutState.layout.bins = [makeBin({ id: binId('bin-1') })];
      mockInteractionState.interaction = { type: 'drag', binIds: ['bin-1'] };

      const { container, rerender } = render(<DragPreview />);

      act(() => {
        dispatchPointerMove(100, 100);
      });

      rerender(<DragPreview />);
      expect(container.firstChild).not.toBeNull();

      // End drag
      mockInteractionState.interaction = null;
      rerender(<DragPreview />);
      expect(container.firstChild).toBeNull();
    });
  });
});
