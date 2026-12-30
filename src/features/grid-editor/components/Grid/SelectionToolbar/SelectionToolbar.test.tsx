import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { SelectionToolbar } from './SelectionToolbar';
import { binId, categoryId, heightUnits, layerId } from '@/core/types';
import type { Category, Layer } from '@/core/types';
import { useLayoutStore } from '@/core/store';
import {
  createTestBin,
  createTestKnifePair,
  createTestLayout,
  resetAllStores,
} from '@/test/testUtils';

vi.mock('@/i18n', () => ({
  useTranslation: () => (key: string, params?: Record<string, unknown>) => {
    if (params) return `${key}:${JSON.stringify(params)}`;
    return key;
  },
}));

// Mock ConfirmDialog to avoid portal complexity in tests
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
        <h2>{title}</h2>
        <p>{message}</p>
        <button data-testid="confirm-btn" onClick={onConfirm}>
          Confirm
        </button>
        <button data-testid="cancel-btn" onClick={onCancel}>
          Cancel
        </button>
      </div>
    ) : null,
}));

const selectedBinIds = [binId('a'), binId('b'), binId('c')];

const mockCategories: Category[] = [
  { id: categoryId('cat1'), name: 'General', color: '#3b82f6' },
  { id: categoryId('cat2'), name: 'Tools', color: '#ef4444' },
];

const mockLayers: Layer[] = [{ id: layerId('layer2'), name: 'Layer 2', height: heightUnits(3) }];

const canvas = document.createElement('div');

function placeAt(el: Element, top: number, bottom: number, left: number, right: number): void {
  el.getBoundingClientRect = () => new DOMRect(left, top, right - left, bottom - top);
  Object.defineProperty(el, 'offsetWidth', { configurable: true, value: right - left });
  Object.defineProperty(el, 'offsetHeight', { configurable: true, value: bottom - top });
}

const defaultProps = {
  selectedBinIds,
  canvasRef: { current: canvas },
  onAlign: vi.fn(),
  onSetCategory: vi.fn(),
  onRotateAll: vi.fn(),
  onMatchHeight: vi.fn(),
  onExpandToFit: vi.fn(),
  onMoveToLayer: vi.fn(),
  onMoveToStash: vi.fn(),
  onDeleteAll: vi.fn(),
  categories: mockCategories,
  otherLayers: mockLayers,
};

describe('SelectionToolbar', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetAllStores();
    for (const id of selectedBinIds) {
      const el = document.createElement('div');
      el.setAttribute('data-bin-id', id);
      placeAt(el, 300, 350, 400, 500);
      document.body.appendChild(el);
    }
    placeAt(canvas, 100, 700, 0, 1000);
  });

  afterEach(() => {
    for (const el of document.querySelectorAll('body > [data-bin-id]')) el.remove();
  });

  it('renders toolbar with bin count', () => {
    render(<SelectionToolbar {...defaultProps} />);
    expect(screen.getByRole('toolbar')).toBeInTheDocument();
    expect(screen.getByText('3')).toBeInTheDocument();
  });

  it('centres over the selection without a transform that scale-in overrides', () => {
    render(<SelectionToolbar {...defaultProps} />);
    const toolbar = screen.getByRole('toolbar');
    expect(toolbar).toHaveClass('animate-scale-in', '-translate-x-1/2');
    expect(toolbar.style.transform).toBe('');
  });

  const placed = (): string[] => {
    const { top, left } = screen.getByRole('toolbar').style;
    return [top, left];
  };

  function scrollBinsTo(top: number, left: number): void {
    for (const el of document.querySelectorAll('[data-bin-id]')) {
      placeAt(el, top, top + 50, left, left + 100);
    }
    fireEvent.scroll(canvas);
  }

  it('follows the bins when the grid scrolls', () => {
    render(<SelectionToolbar {...defaultProps} />);
    expect(placed()).toEqual(['256px', '450px']);
    scrollBinsTo(220, 460);
    expect(placed()).toEqual(['176px', '510px']);
  });

  it('follows bins that move in the same render', () => {
    function Zoomed({ top }: { top: number }) {
      return (
        <>
          <div
            data-bin-id="zoomed"
            data-top={top}
            ref={(el) => {
              if (!el) return;
              const y = Number(el.dataset.top);
              placeAt(el, y, y + 50, 400, 500);
            }}
          />
          <SelectionToolbar {...defaultProps} selectedBinIds={[binId('zoomed')]} />
        </>
      );
    }
    const { rerender } = render(<Zoomed top={300} />);
    rerender(<Zoomed top={400} />);
    expect(placed()).toEqual(['356px', '450px']);
  });

  it('stays at the edge of the grid when the bins scroll out of view', () => {
    render(<SelectionToolbar {...defaultProps} />);
    scrollBinsTo(-500, 400);
    expect(placed()[0]).toBe('100px');
    scrollBinsTo(1200, 400);
    expect(placed()[0]).toBe('656px');
  });

  it('stands over the edge of the grid for the first row, so that it covers no bin', () => {
    render(<SelectionToolbar {...defaultProps} />);
    scrollBinsTo(124, 400);
    expect(placed()[0]).toBe('80px');
  });

  it('stands where the bins end up while they still grow into place', () => {
    for (const el of document.querySelectorAll('[data-bin-id]')) {
      el.getBoundingClientRect = () => new DOMRect(405, 302.5, 90, 45);
    }
    render(<SelectionToolbar {...defaultProps} />);
    expect(placed()).toEqual(['256px', '450px']);
  });

  it('renders 4 alignment buttons', () => {
    render(<SelectionToolbar {...defaultProps} />);
    expect(screen.getByLabelText('commandPalette.alignLeft')).toBeInTheDocument();
    expect(screen.getByLabelText('commandPalette.alignTop')).toBeInTheDocument();
    expect(screen.getByLabelText('commandPalette.alignBottom')).toBeInTheDocument();
    expect(screen.getByLabelText('commandPalette.alignRight')).toBeInTheDocument();
  });

  it('renders category color dots', () => {
    render(<SelectionToolbar {...defaultProps} />);
    const catButtons = screen.getAllByLabelText(/selectionToolbar\.setCategory/);
    expect(catButtons).toHaveLength(2);
  });

  it('calls onSetCategory when category dot clicked', () => {
    render(<SelectionToolbar {...defaultProps} />);
    const catButtons = screen.getAllByLabelText(/selectionToolbar\.setCategory/);
    fireEvent.click(catButtons[1]);
    expect(defaultProps.onSetCategory).toHaveBeenCalledWith(categoryId('cat2'));
  });

  it('calls onRotateAll when rotate button clicked', () => {
    render(<SelectionToolbar {...defaultProps} />);
    fireEvent.click(screen.getByLabelText('selectionToolbar.rotateAll'));
    expect(defaultProps.onRotateAll).toHaveBeenCalled();
  });

  it('calls onMatchHeight when height button clicked', () => {
    render(<SelectionToolbar {...defaultProps} />);
    fireEvent.click(screen.getByLabelText('selectionToolbar.matchHeight'));
    expect(defaultProps.onMatchHeight).toHaveBeenCalled();
  });

  it('calls onExpandToFit when expand button clicked', () => {
    render(<SelectionToolbar {...defaultProps} />);
    fireEvent.click(screen.getByLabelText('selectionToolbar.expandToFit'));
    expect(defaultProps.onExpandToFit).toHaveBeenCalled();
  });

  it('renders layer select with other layers', () => {
    render(<SelectionToolbar {...defaultProps} />);
    const select = screen.getByLabelText('selectionToolbar.moveToLayer');
    expect(select).toBeInTheDocument();
    expect(screen.getByText('Layer 2')).toBeInTheDocument();
  });

  it('calls onMoveToLayer when layer selected', () => {
    render(<SelectionToolbar {...defaultProps} />);
    const select = screen.getByLabelText('selectionToolbar.moveToLayer');
    fireEvent.change(select, { target: { value: layerId('layer2') } });
    expect(defaultProps.onMoveToLayer).toHaveBeenCalledWith(layerId('layer2'));
  });

  it('calls onMoveToStash when stash button clicked', () => {
    render(<SelectionToolbar {...defaultProps} />);
    fireEvent.click(screen.getByLabelText('selectionToolbar.moveToStash'));
    expect(defaultProps.onMoveToStash).toHaveBeenCalled();
  });

  it('shows confirm dialog on delete click, then calls onDeleteAll on confirm', () => {
    render(<SelectionToolbar {...defaultProps} />);

    // Click delete button
    fireEvent.click(screen.getByLabelText('selectionToolbar.deleteAll'));
    expect(screen.getByTestId('confirm-dialog')).toBeInTheDocument();

    // Confirm deletion
    fireEvent.click(screen.getByTestId('confirm-btn'));
    expect(defaultProps.onDeleteAll).toHaveBeenCalled();
  });

  it.each([
    { name: 'the partner of one selected half', selected: ['a', 'b', 'block'], count: 4 },
    { name: 'both selected halves one time', selected: ['a', 'block', 'rest'], count: 3 },
    { name: 'only the selected bins without a paired bin', selected: ['a', 'b'], count: 2 },
  ])('counts $name in the delete dialog', ({ selected, count }) => {
    useLayoutStore.setState({
      layout: createTestLayout({
        bins: [
          createTestBin({ id: binId('a') }),
          createTestBin({ id: binId('b') }),
          ...createTestKnifePair(),
        ],
      }),
    });
    render(<SelectionToolbar {...defaultProps} selectedBinIds={selected.map(binId)} />);

    fireEvent.click(screen.getByLabelText('selectionToolbar.deleteAll'));

    const params = JSON.stringify({ count });
    expect(screen.getByText(`selectionToolbar.deleteConfirmTitle:${params}`)).toBeInTheDocument();
    expect(screen.getByText(`selectionToolbar.deleteConfirmMessage:${params}`)).toBeInTheDocument();
  });

  it('hides confirm dialog on cancel', () => {
    render(<SelectionToolbar {...defaultProps} />);

    fireEvent.click(screen.getByLabelText('selectionToolbar.deleteAll'));
    fireEvent.click(screen.getByTestId('cancel-btn'));
    expect(screen.queryByTestId('confirm-dialog')).not.toBeInTheDocument();
  });
});
