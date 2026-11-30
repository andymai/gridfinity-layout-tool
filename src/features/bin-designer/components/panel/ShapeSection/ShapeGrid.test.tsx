import { describe, it, expect, vi, afterEach } from 'vitest';
import { useState } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { buildFullMask } from '@/shared/utils/cellMask';
import { ShapeGrid } from './ShapeGrid';
import { SHAPE_GRID_CHROME_PX } from './shapeGridFit';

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

const CELL_PX = 20;

/**
 * jsdom has no layout or hit-testing. Size a 4-column grid's cells to CELL_PX,
 * and place and hit-test them as squares from the viewport origin.
 */
function mockCellLayout(): void {
  mockLayout(4 * CELL_PX + SHAPE_GRID_CHROME_PX, 1000);
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
    this: HTMLElement
  ) {
    const col = Number(this.getAttribute('aria-colindex'));
    const row = Number(this.getAttribute('aria-rowindex'));
    if (!col || !row) return new DOMRect();
    return new DOMRect((col - 1) * CELL_PX, (row - 1) * CELL_PX, CELL_PX, CELL_PX);
  });
  Object.defineProperty(document, 'elementFromPoint', {
    configurable: true,
    value: (x: number, y: number): Element | null => {
      const col = String(Math.floor(x / CELL_PX) + 1);
      const row = String(Math.floor(y / CELL_PX) + 1);
      const cell = screen
        .getAllByRole('gridcell')
        .find(
          (c) => c.getAttribute('aria-colindex') === col && c.getAttribute('aria-rowindex') === row
        );
      return cell ?? document.body;
    },
  });
}

function centreOf([col, row]: readonly [number, number]): { clientX: number; clientY: number } {
  return { clientX: (col - 0.5) * CELL_PX, clientY: (row - 0.5) * CELL_PX };
}

/** A browser's first pointer with its main button down. jsdom sets `isPrimary` false. */
const DOWN = { pointerId: 7, isPrimary: true, button: 0, buttons: 1 } as const;

/**
 * Press on the first aria position, move through the rest, release on the last.
 * The mouse moves go to the grid, which takes the capture. The touch moves go
 * to the pressed cell and bubble, as they do when the capture fails.
 */
function stroke(
  pointerType: 'mouse' | 'touch',
  path: ReadonlyArray<readonly [number, number]>
): void {
  const pointer = { ...DOWN, pointerType };
  const pressed = cellAt(...path[0]);
  fireEvent.pointerDown(pressed, { ...pointer, ...centreOf(path[0]) });
  const moveTarget = pointerType === 'mouse' ? screen.getByRole('grid') : pressed;
  for (const point of path.slice(1)) {
    fireEvent.pointerMove(moveTarget, { ...pointer, ...centreOf(point) });
  }
  fireEvent.pointerUp(moveTarget, {
    ...pointer,
    buttons: 0,
    ...centreOf(path[path.length - 1]),
  });
}

afterEach(() => {
  Reflect.deleteProperty(HTMLElement.prototype, 'clientWidth');
  Reflect.deleteProperty(HTMLElement.prototype, 'clientHeight');
  Reflect.deleteProperty(document, 'elementFromPoint');
  vi.restoreAllMocks();
});

describe('ShapeGrid drag painting', () => {
  // A 4 × 4 mask: aria row 4 is mask row 0, aria column 1 is mask column 0.
  describe.each(['mouse', 'touch'] as const)('with a %s', (pointerType) => {
    it.each([
      [
        'left to right',
        [
          [1, 4],
          [2, 4],
          [3, 4],
          [4, 4],
        ],
        [
          [0, 0],
          [1, 0],
          [2, 0],
          [3, 0],
        ],
      ],
      [
        'right to left',
        [
          [4, 4],
          [3, 4],
          [2, 4],
          [1, 4],
        ],
        [
          [3, 0],
          [2, 0],
          [1, 0],
          [0, 0],
        ],
      ],
      [
        'bottom to top',
        [
          [2, 4],
          [2, 3],
          [2, 2],
          [2, 1],
        ],
        [
          [1, 0],
          [1, 1],
          [1, 2],
          [1, 3],
        ],
      ],
      [
        'top to bottom',
        [
          [3, 1],
          [3, 2],
          [3, 3],
          [3, 4],
        ],
        [
          [2, 3],
          [2, 2],
          [2, 1],
          [2, 0],
        ],
      ],
    ] as const)('a drag %s paints every cell it crosses', (_, path, toggled) => {
      mockCellLayout();
      const onToggleCell = vi.fn();
      renderGrid({ onToggleCell });
      stroke(pointerType, path);
      expect(onToggleCell.mock.calls).toEqual(toggled);
    });

    it('a fast drag paints the cells between two move events', () => {
      mockCellLayout();
      const onToggleCell = vi.fn();
      renderGrid({ onToggleCell });
      stroke(pointerType, [
        [1, 4],
        [4, 4],
      ]);
      expect(onToggleCell.mock.calls).toEqual([
        [0, 0],
        [1, 0],
        [2, 0],
        [3, 0],
      ]);
    });

    it('paints with the state the first cell took, and never flips a cell back', () => {
      mockCellLayout();
      const mask = buildFullMask(2, 2);
      mask.cells[1] = 0;
      mask.cells[3] = 0;
      const onToggleCell = vi.fn();
      renderGrid({ mask, onToggleCell });
      // The first cell is filled, so the drag clears: the empty cells stay empty,
      // and the return pass over the same cells toggles nothing.
      stroke(pointerType, [
        [1, 4],
        [4, 4],
        [1, 4],
      ]);
      expect(onToggleCell.mock.calls).toEqual([
        [0, 0],
        [2, 0],
      ]);
    });

    it('paints nothing on a move after the release', () => {
      mockCellLayout();
      const onToggleCell = vi.fn();
      renderGrid({ onToggleCell });
      stroke(pointerType, [[1, 4]]);
      fireEvent.pointerMove(screen.getByRole('grid'), {
        ...DOWN,
        pointerType,
        ...centreOf([3, 4]),
      });
      expect(onToggleCell.mock.calls).toEqual([[0, 0]]);
    });
  });

  it('ends the stroke on a move with no button down, as after a missed release', () => {
    mockCellLayout();
    const onToggleCell = vi.fn();
    renderGrid({ onToggleCell });
    const grid = screen.getByRole('grid');
    fireEvent.pointerDown(cellAt(1, 4), { ...DOWN, pointerType: 'mouse', ...centreOf([1, 4]) });
    fireEvent.pointerMove(grid, { ...DOWN, buttons: 0, pointerType: 'mouse', ...centreOf([2, 4]) });
    fireEvent.pointerMove(grid, { ...DOWN, pointerType: 'mouse', ...centreOf([3, 4]) });
    expect(onToggleCell.mock.calls).toEqual([[0, 0]]);
  });

  it('ends the stroke on a pointercancel', () => {
    mockCellLayout();
    const onToggleCell = vi.fn();
    renderGrid({ onToggleCell });
    const grid = screen.getByRole('grid');
    const pointer = { ...DOWN, pointerType: 'touch' };
    fireEvent.pointerDown(cellAt(1, 4), { ...pointer, ...centreOf([1, 4]) });
    fireEvent.pointerCancel(grid, { ...pointer, ...centreOf([1, 4]) });
    fireEvent.pointerMove(grid, { ...pointer, ...centreOf([3, 4]) });
    expect(onToggleCell.mock.calls).toEqual([[0, 0]]);
  });

  it('keeps the stroke when another pointer is released', () => {
    mockCellLayout();
    const onToggleCell = vi.fn();
    renderGrid({ onToggleCell });
    const grid = screen.getByRole('grid');
    const first = { ...DOWN, pointerId: 1, pointerType: 'touch' };
    fireEvent.pointerDown(cellAt(1, 4), { ...first, ...centreOf([1, 4]) });
    fireEvent.pointerUp(grid, { ...first, pointerId: 2, buttons: 0, ...centreOf([4, 1]) });
    fireEvent.pointerMove(grid, { ...first, ...centreOf([2, 4]) });
    expect(onToggleCell.mock.calls).toEqual([
      [0, 0],
      [1, 0],
    ]);
  });

  it('a press with another mouse button toggles nothing', () => {
    mockCellLayout();
    const onToggleCell = vi.fn();
    renderGrid({ onToggleCell });
    fireEvent.pointerDown(cellAt(1, 4), {
      ...DOWN,
      button: 2,
      buttons: 2,
      pointerType: 'mouse',
      ...centreOf([1, 4]),
    });
    expect(onToggleCell).not.toHaveBeenCalled();
  });

  it('a second finger toggles nothing, and the first finger keeps painting', () => {
    mockCellLayout();
    const onToggleCell = vi.fn();
    renderGrid({ onToggleCell });
    const grid = screen.getByRole('grid');
    const first = { ...DOWN, pointerId: 1, pointerType: 'touch' };
    fireEvent.pointerDown(cellAt(1, 4), { ...first, ...centreOf([1, 4]) });
    fireEvent.pointerDown(cellAt(4, 1), {
      ...DOWN,
      pointerId: 2,
      isPrimary: false,
      pointerType: 'touch',
      ...centreOf([4, 1]),
    });
    fireEvent.pointerMove(grid, { ...first, ...centreOf([2, 4]) });
    expect(onToggleCell.mock.calls).toEqual([
      [0, 0],
      [1, 0],
    ]);
  });

  it('keeps painting when the pointer leaves the grid and comes back', () => {
    mockCellLayout();
    const onToggleCell = vi.fn();
    renderGrid({ onToggleCell });
    const grid = screen.getByRole('grid');
    const pointer = { ...DOWN, pointerType: 'mouse' };
    fireEvent.pointerDown(cellAt(1, 4), { ...pointer, ...centreOf([1, 4]) });
    // Aria row 6 is below the grid: the pointer goes out, along and back in.
    fireEvent.pointerLeave(grid, { ...pointer, ...centreOf([1, 6]) });
    fireEvent.pointerMove(grid, { ...pointer, ...centreOf([1, 6]) });
    fireEvent.pointerMove(grid, { ...pointer, ...centreOf([3, 6]) });
    fireEvent.pointerMove(grid, { ...pointer, ...centreOf([3, 4]) });
    expect(onToggleCell.mock.calls).toEqual([
      [0, 0],
      [2, 0],
    ]);
  });

  it('ignores the moves of a second pointer', () => {
    mockCellLayout();
    const onToggleCell = vi.fn();
    renderGrid({ onToggleCell });
    fireEvent.pointerDown(cellAt(1, 4), {
      ...DOWN,
      pointerId: 1,
      pointerType: 'touch',
      ...centreOf([1, 4]),
    });
    fireEvent.pointerMove(screen.getByRole('grid'), {
      ...DOWN,
      pointerId: 2,
      pointerType: 'touch',
      ...centreOf([3, 4]),
    });
    expect(onToggleCell.mock.calls).toEqual([[0, 0]]);
  });

  describe('when a toggle moves the grid (a custom shape adds a hint above it)', () => {
    function MovingGrid({ onToggle }: { readonly onToggle: () => void }) {
      const [mask, setMask] = useState(() => buildFullMask(2, 2));
      return (
        <div data-testid="panel" style={{ overflowY: 'auto' }}>
          <ShapeGrid
            mask={mask}
            ariaLabel="Test grid"
            cellLabel={(c, r) => `c${c}r${r}`}
            onToggleCell={(col, row) => {
              onToggle();
              setMask((m) => ({
                ...m,
                cells: m.cells.map((v, i) => (i === row * m.cols + col ? (v === 1 ? 0 : 1) : v)),
              }));
            }}
          />
        </div>
      );
    }

    /** Each toggle grows the content above the grid, as the Overhang hint does. */
    function renderMovingGrid(): HTMLElement {
      let contentAbove = 100;
      vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
        this: HTMLElement
      ) {
        const top =
          this.getAttribute('role') === 'grid'
            ? contentAbove - screen.getByTestId('panel').scrollTop
            : 0;
        return new DOMRect(0, top, 100, 100);
      });
      render(<MovingGrid onToggle={() => (contentAbove += 18)} />);
      return screen.getByTestId('panel');
    }

    it('during a stroke, scrolls the panel by the same distance, so the grid stays under the pointer', () => {
      const panel = renderMovingGrid();
      fireEvent.pointerDown(cellAt(1, 4), { ...DOWN, pointerType: 'mouse' });
      expect(panel.scrollTop).toBe(18);
      expect(screen.getByRole('grid').getBoundingClientRect().top).toBe(100);
    });

    it('corrects each toggle once: a later change outside the stroke leaves a user scroll alone', () => {
      const panel = renderMovingGrid();
      // No release: the stroke stays open, as when the page misses one.
      fireEvent.pointerDown(cellAt(1, 4), { ...DOWN, pointerType: 'mouse' });
      panel.scrollTop = 50;
      fireEvent.keyDown(cellAt(4, 4), { key: 'Enter' });
      expect(panel.scrollTop).toBe(50);
    });

    it('with no stroke, leaves the panel scroll alone', () => {
      const panel = renderMovingGrid();
      fireEvent.keyDown(cellAt(1, 4), { key: 'Enter' });
      expect(panel.scrollTop).toBe(0);
    });
  });

  it('skips points that land outside the grid', () => {
    mockCellLayout();
    const onToggleCell = vi.fn();
    renderGrid({ onToggleCell });
    stroke('mouse', [
      [4, 4],
      [8, 4],
    ]);
    expect(onToggleCell.mock.calls).toEqual([[3, 0]]);
  });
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
      fireEvent.pointerDown(cellAt(visualCol, visualRow), DOWN);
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
    fireEvent.pointerDown(cells[0], DOWN);
    expect(onToggleCell).toHaveBeenCalledTimes(1);
    const [col, row] = onToggleCell.mock.calls[0];
    expect(col).toBe(0);
    expect(row).toBe(0);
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
});
