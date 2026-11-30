import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { buildFullMask } from '@/shared/utils/cellMask';
import { ShapeGrid } from './ShapeGrid';

function renderGrid(overrides: Partial<Parameters<typeof ShapeGrid>[0]> = {}) {
  const mask = overrides.mask ?? buildFullMask(2, 2); // 4×4 cells
  const onToggleCell = overrides.onToggleCell ?? vi.fn();
  const cellLabel = overrides.cellLabel ?? ((c, r, f) => `c${c}r${r}-${f ? 'f' : 'e'}`);
  const ariaLabel = overrides.ariaLabel ?? 'Test grid';
  return {
    mask,
    onToggleCell,
    ...render(
      <div data-testid="panel" style={{ overflowY: 'auto' }}>
        <ShapeGrid
          mask={mask}
          onToggleCell={onToggleCell}
          cellLabel={cellLabel}
          ariaLabel={ariaLabel}
        />
      </div>
    ),
  };
}

/** jsdom has no layout: give the grid's frame a width and its panel a height. */
function mockLayout(frameWidth: number, panelHeight: number): void {
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', {
    configurable: true,
    get(this: HTMLElement) {
      return this.firstElementChild?.getAttribute('role') === 'grid' ? frameWidth : 0;
    },
  });
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', {
    configurable: true,
    get(this: HTMLElement) {
      return this.dataset.testid === 'panel' ? panelHeight : 0;
    },
  });
}

function mockCoarsePointer(): void {
  vi.spyOn(window, 'matchMedia').mockImplementation(
    (query: string) =>
      ({
        matches: query === '(pointer: coarse)',
        media: query,
        addEventListener: () => {},
        removeEventListener: () => {},
      }) as unknown as MediaQueryList
  );
}

/** The cell at a 1-based aria position, counted from the top-left. */
function cellAt(col: number, row: number): HTMLElement {
  const cell = screen
    .getAllByRole('gridcell')
    .find(
      (c) =>
        c.getAttribute('aria-colindex') === String(col) &&
        c.getAttribute('aria-rowindex') === String(row)
    );
  if (!cell) throw new Error(`no cell at ${col}, ${row}`);
  return cell;
}

afterEach(() => {
  Reflect.deleteProperty(HTMLElement.prototype, 'clientWidth');
  Reflect.deleteProperty(HTMLElement.prototype, 'clientHeight');
  vi.restoreAllMocks();
});

describe('ShapeGrid sizing', () => {
  it('uses a 320 px card before the frame has a width', () => {
    renderGrid();
    const grid = screen.getByRole('grid');
    expect(grid.style.width).toBe('320px');
    expect(grid.style.height).toBe('320px');
  });

  it('fits a 4.5 × 12 half-grid bin to the panel height with square cells', () => {
    mockLayout(287, 705);
    renderGrid({ mask: buildFullMask(4.5, 12) });
    const grid = screen.getByRole('grid');
    expect(grid.style.width).toBe('227px');
    expect(grid.style.height).toBe('572px');
  });

  it('holds a 16-wide half-grid bin at 12 px cells, wider than its frame', () => {
    mockLayout(287, 705);
    renderGrid({ mask: buildFullMask(16, 16) });
    const grid = screen.getByRole('grid');
    expect(grid.style.width).toBe('404px');
    expect(grid.parentElement?.className).toContain('overflow-x-auto');
  });

  it('on a touch screen, shrinks a 16-wide half-grid bin to fit its frame and panel', () => {
    mockLayout(366, 383);
    mockCoarsePointer();
    renderGrid({ mask: buildFullMask(16, 16) });
    const grid = screen.getByRole('grid');
    expect(grid.style.width).toBe('244px');
    expect(grid.style.height).toBe('244px');
  });
});

describe('ShapeGrid clicks on a 32 × 32 grid', () => {
  it.each([
    [1, 32, 0, 0],
    [32, 32, 31, 0],
    [1, 1, 0, 31],
    [32, 1, 31, 31],
    [17, 9, 16, 23],
  ])(
    'the cell at aria column %i, aria row %i toggles mask cell (%i, %i)',
    (visualCol, visualRow, col, row) => {
      const onToggleCell = vi.fn();
      renderGrid({ mask: buildFullMask(16, 16), onToggleCell });
      expect(screen.getAllByRole('gridcell')).toHaveLength(32 * 32);
      fireEvent.pointerDown(cellAt(visualCol, visualRow));
      expect(onToggleCell).toHaveBeenCalledExactlyOnceWith(col, row);
    }
  );
});

describe('ShapeGrid', () => {
  it('renders a grid with rows*cols cells', () => {
    renderGrid();
    // 4×4 mask = 16 cells
    expect(screen.getAllByRole('gridcell')).toHaveLength(16);
  });

  it('reports aria-selected=true for filled cells and false for empty', () => {
    const mask = buildFullMask(1, 1); // 2×2, all filled
    mask.cells[0] = 0; // bottom-left empty
    renderGrid({ mask });
    const cells = screen.getAllByRole('gridcell');
    const empty = cells.find((c) => c.getAttribute('aria-selected') === 'false');
    const filled = cells.find((c) => c.getAttribute('aria-selected') === 'true');
    expect(empty).toBeDefined();
    expect(filled).toBeDefined();
  });

  it('calls onToggleCell with (col, row) on pointer-down', () => {
    const onToggleCell = vi.fn();
    renderGrid({ onToggleCell });
    const cells = screen.getAllByRole('gridcell');
    // DOM order matches data order (row 0 first); flex-col-reverse flips only
    // the visual stacking, so cells[0] = mask (col 0, row 0) = bottom-left.
    fireEvent.pointerDown(cells[0]);
    expect(onToggleCell).toHaveBeenCalledTimes(1);
    const [col, row] = onToggleCell.mock.calls[0];
    expect(col).toBe(0);
    expect(row).toBe(0);
  });

  it('drag-paints: subsequent pointer-enter cells follow the drag mode', () => {
    const onToggleCell = vi.fn();
    renderGrid({ onToggleCell });
    const cells = screen.getAllByRole('gridcell');
    // Start drag on first cell (toggles it).
    fireEvent.pointerDown(cells[0]);
    // Enter next cell with active drag -- should toggle too.
    fireEvent.pointerEnter(cells[1]);
    expect(onToggleCell).toHaveBeenCalledTimes(2);
  });

  it('does not re-toggle the same cell during one drag', () => {
    const onToggleCell = vi.fn();
    renderGrid({ onToggleCell });
    const cells = screen.getAllByRole('gridcell');
    fireEvent.pointerDown(cells[0]);
    fireEvent.pointerEnter(cells[0]); // re-enter same cell
    expect(onToggleCell).toHaveBeenCalledTimes(1);
  });

  it('lets every cell shrink below its content min so a wide grid does not overflow (#4271)', () => {
    // A half-grid 8×5 footprint is a 16×10 cell grid. Each cell must carry
    // `min-w-0` or CSS grid's default `min-width: auto` floors each 1fr column
    // at the Button's own padding, overflowing the fixed-width card and clipping
    // the rightmost cells. jsdom has no layout engine, so guard the class itself.
    renderGrid({ mask: buildFullMask(8, 5) });
    const cells = screen.getAllByRole('gridcell');
    expect(cells).toHaveLength(16 * 10);
    for (const cell of cells) {
      expect(cell.className).toContain('min-w-0');
    }
  });

  it('ends the drag on pointer-up', () => {
    const onToggleCell = vi.fn();
    renderGrid({ onToggleCell });
    const cells = screen.getAllByRole('gridcell');
    fireEvent.pointerDown(cells[0]);
    fireEvent.pointerUp(screen.getByRole('grid'));
    // Enter should no longer toggle now that drag ended.
    fireEvent.pointerEnter(cells[2]);
    expect(onToggleCell).toHaveBeenCalledTimes(1);
  });
});
