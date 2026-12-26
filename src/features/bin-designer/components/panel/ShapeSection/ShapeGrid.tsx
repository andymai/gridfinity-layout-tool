import { useRef, useCallback, useLayoutEffect, useMemo, useState } from 'react';
import type { KeyboardEvent, PointerEvent, RefObject } from 'react';
import { Button } from '@/design-system';
import { MASK_CELLS_PER_UNIT, type CellMask } from '@/shared/utils/cellMask';
import { onMediaQueryChange } from '@/shared/utils/mediaQueryListener';
import {
  getPreviewBorderColor,
  usePreviewColor,
} from '@/features/bin-designer/hooks/usePreviewColor';
import { fitShapeGrid, SHAPE_GRID_MAX_WIDTH_PX, type ShapeGridSpace } from './shapeGridFit';

const UNMEASURED_SPACE: ShapeGridSpace = {
  frameWidth: SHAPE_GRID_MAX_WIDTH_PX,
  panelHeight: Number.POSITIVE_INFINITY,
  coarsePointer: false,
};

function findScrollParent(el: HTMLElement): HTMLElement | null {
  for (let node = el.parentElement; node; node = node.parentElement) {
    const { overflowY } = getComputedStyle(node);
    if (overflowY === 'auto' || overflowY === 'scroll') return node;
  }
  return null;
}

function useGridSpace(frameRef: RefObject<HTMLDivElement | null>): ShapeGridSpace {
  const [space, setSpace] = useState<ShapeGridSpace | null>(null);

  useLayoutEffect(() => {
    const frame = frameRef.current;
    if (!frame) return;
    const panel = findScrollParent(frame);
    const pointerQuery = window.matchMedia('(pointer: coarse)');
    const measure = () => {
      const frameWidth = frame.clientWidth;
      // A frame with no layout yet would size every cell to the minimum.
      if (frameWidth === 0) return;
      const panelHeight = panel?.clientHeight ?? window.innerHeight;
      const coarsePointer = pointerQuery.matches;
      setSpace((prev) =>
        prev?.frameWidth === frameWidth &&
        prev.panelHeight === panelHeight &&
        prev.coarsePointer === coarsePointer
          ? prev
          : { frameWidth, panelHeight, coarsePointer }
      );
    };
    measure();
    const stopPointerQuery = onMediaQueryChange(pointerQuery, measure);
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    observer?.observe(frame);
    if (panel) observer?.observe(panel);
    return () => {
      stopPointerQuery();
      observer?.disconnect();
    };
  }, [frameRef]);

  return space ?? UNMEASURED_SPACE;
}

interface Stroke {
  readonly pointerId: number;
  readonly fill: boolean;
  readonly painted: Set<number>;
  /** The grid's viewport top just before a toggle that has not rendered yet. */
  topBeforeToggle: number | null;
  x: number;
  y: number;
}

interface ShapeGridProps {
  readonly mask: CellMask;
  readonly onToggleCell: (col: number, row: number) => void;
  readonly ariaLabel: string;
  /** Template `Cell {col}, {row} — {state}`, with `{state}` replaced by filled/empty. */
  readonly cellLabel: (col: number, row: number, filled: boolean) => string;
}

/**
 * Paint-style grid editor for a half-bin-resolution CellMask.
 *
 * Visually mirrors the compartment-grid UI: one rounded card of square cells,
 * inset box-shadow borders (so merged cells read as one region), and dots at
 * the 1u internal intersections. `fitShapeGrid` sizes the cells to the panel.
 *
 * Origin is bottom-left to match the generator's coordinate system;
 * `flex-col-reverse` flips the y-axis so row 0 renders at the visual bottom.
 *
 * Interaction:
 *   - Click a cell to toggle filled/empty.
 *   - Click-drag to paint continuously: the drag direction locks to
 *     the first toggle (fill → empty or empty → fill) so running over a
 *     mix of cells during the drag doesn't ping-pong.
 *   - Enter/Space on a focused cell toggles that cell for keyboard users.
 */
export function ShapeGrid({ mask, onToggleCell, ariaLabel, cellLabel }: ShapeGridProps) {
  const strokeRef = useRef<Stroke | null>(null);
  const frameRef = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);

  const { cols, rows, cells } = mask;
  const space = useGridSpace(frameRef);
  const fit = useMemo(() => fitShapeGrid(cols, rows, space), [cols, rows, space]);
  const previewColor = usePreviewColor();
  const borderColor = useMemo(() => getPreviewBorderColor(previewColor), [previewColor]);

  const endStroke = useCallback((e: { readonly pointerId: number }) => {
    if (strokeRef.current?.pointerId === e.pointerId) strokeRef.current = null;
  }, []);

  const handlePointerDown = useCallback(
    (e: PointerEvent<HTMLButtonElement>, col: number, row: number) => {
      if (e.button !== 0 || !e.isPrimary) return;
      // The grid takes the capture, so it gets each move and the release, also
      // off the grid. Without the off-grid moves, a stroke that comes back
      // paints a straight line from the point where it went out.
      try {
        gridRef.current?.setPointerCapture(e.pointerId);
      } catch {
        // The moves still bubble to the grid while the pointer is over it.
      }
      const idx = row * cols + col;
      strokeRef.current = {
        pointerId: e.pointerId,
        fill: cells[idx] !== 1,
        painted: new Set([idx]),
        topBeforeToggle: gridRef.current?.getBoundingClientRect().top ?? null,
        x: e.clientX,
        y: e.clientY,
      };
      onToggleCell(col, row);
    },
    [cells, cols, onToggleCell]
  );

  // A toggle can change the panel above the grid: the first custom cell adds
  // the Overhang hint. Scroll the panel by the same distance before paint, so
  // the rest of the stroke stays on the row under the pointer.
  useLayoutEffect(() => {
    const stroke = strokeRef.current;
    const grid = gridRef.current;
    const frame = frameRef.current;
    if (!stroke || stroke.topBeforeToggle === null || !grid || !frame) return;
    const shift = grid.getBoundingClientRect().top - stroke.topBeforeToggle;
    stroke.topBeforeToggle = null;
    if (Math.abs(shift) < 0.5) return;
    const scroller = findScrollParent(frame) ?? document.scrollingElement;
    if (scroller) scroller.scrollTop += shift;
  }, [cells]);

  const paintAt = (stroke: Stroke, x: number, y: number): DOMRect | null => {
    // The browser's hit-test sees what the user sees: the frame's sideways
    // scroll, the panel's scroll and anything drawn over the grid.
    const grid = gridRef.current;
    const cell = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-col]');
    if (!grid || !cell || !grid.contains(cell)) return null;
    const box = cell.getBoundingClientRect();
    const col = Number(cell.dataset.col);
    const row = Number(cell.dataset.row);
    const idx = row * cols + col;
    if (stroke.painted.has(idx)) return box;
    stroke.painted.add(idx);
    if ((cells[idx] === 1) === stroke.fill) return box;
    stroke.topBeforeToggle = grid.getBoundingClientRect().top;
    onToggleCell(col, row);
    return box;
  };

  const handlePointerMove = (e: PointerEvent<HTMLDivElement>): void => {
    const stroke = strokeRef.current;
    if (!stroke || stroke.pointerId !== e.pointerId) return;
    // The page can miss a release (outside the window, or after a context
    // menu). Then the next move has no button down.
    if ((e.buttons & 1) === 0) {
      strokeRef.current = null;
      return;
    }
    // One move can jump several cells, so sample the segment from the last
    // move at a quarter cell. A sample inside the cell hit last cannot find a
    // new cell, so it skips the hit-test, which is slow on a large page.
    const dx = e.clientX - stroke.x;
    const dy = e.clientY - stroke.y;
    const steps = Math.ceil(Math.hypot(dx, dy) / Math.max(1, fit.cellPx / 4));
    let box: DOMRect | null = null;
    for (let i = 1; i <= steps; i++) {
      const x = stroke.x + (dx * i) / steps;
      const y = stroke.y + (dy * i) / steps;
      if (box && x >= box.left && x < box.right && y >= box.top && y < box.bottom) continue;
      box = paintAt(stroke, x, y);
    }
    stroke.x = e.clientX;
    stroke.y = e.clientY;
  };

  const handleCellKeyDown = useCallback(
    (e: KeyboardEvent<HTMLButtonElement>, col: number, row: number) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        onToggleCell(col, row);
      }
    },
    [onToggleCell]
  );

  // Dots at internal 1u intersections (every MASK_CELLS_PER_UNIT cells),
  // matching the compartment grid's divider-junction affordance.
  const gridDots = useMemo(() => {
    const dots: Array<{ x: number; y: number }> = [];
    for (let iu = 1; iu * MASK_CELLS_PER_UNIT < cols; iu++) {
      for (let iv = 1; iv * MASK_CELLS_PER_UNIT < rows; iv++) {
        dots.push({
          x: (iu * MASK_CELLS_PER_UNIT) / cols,
          y: (iv * MASK_CELLS_PER_UNIT) / rows,
        });
      }
    }
    return dots;
  }, [cols, rows]);

  // A panel resize changes only the card size: the cells fill `1fr` tracks,
  // so they need no new render while the panel width moves.
  const cellRows = useMemo(
    () => (
      // flex-col-reverse puts row 0 at the visual bottom, matching the bin
      // generator's bottom-left origin. No row gaps: borders (via inset
      // box-shadow) define cell edges, so merged filled runs read as one region.
      <div className="relative flex h-full w-full flex-col-reverse">
        {Array.from({ length: rows }, (_, row) => (
          <div
            key={row}
            className="grid flex-1"
            style={{ gridTemplateColumns: `repeat(${cols}, 1fr)` }}
          >
            {Array.from({ length: cols }, (_, col) => {
              const idx = row * cols + col;
              const filled = cells[idx] === 1;
              const visualRow = rows - 1 - row;
              return (
                <ShapeCell
                  key={col}
                  col={col}
                  row={row}
                  cols={cols}
                  rows={rows}
                  filled={filled}
                  fillColor={previewColor}
                  borderColor={borderColor}
                  ariaRowIndex={visualRow + 1}
                  ariaColIndex={col + 1}
                  ariaLabel={cellLabel(col + 1, visualRow + 1, filled)}
                  onPointerDown={handlePointerDown}
                  onKeyDown={handleCellKeyDown}
                />
              );
            })}
          </div>
        ))}
      </div>
    ),
    [rows, cols, cells, previewColor, borderColor, cellLabel, handlePointerDown, handleCellKeyDown]
  );

  return (
    <div ref={frameRef} className="scrollbar-thin w-full overflow-x-auto">
      <div
        ref={gridRef}
        role="grid"
        aria-label={ariaLabel}
        aria-rowcount={rows}
        aria-colcount={cols}
        className="relative mx-auto select-none rounded-lg border-2 border-stroke-subtle bg-surface-elevated p-[8px]"
        style={{
          width: fit.widthPx,
          height: fit.heightPx,
          // Prevent the browser from hijacking the drag for panning/scrolling,
          // which would cancel the paint stroke mid-gesture on touch devices.
          touchAction: 'none',
          // The grid holds the capture during a stroke, so its cursor can
          // show in place of the cell's.
          cursor: 'crosshair',
        }}
        onPointerMove={handlePointerMove}
        onPointerUp={endStroke}
        onPointerCancel={endStroke}
      >
        {gridDots.length > 0 && (
          <div className="pointer-events-none absolute inset-[8px]">
            {gridDots.map(({ x, y }, i) => (
              <div
                key={i}
                className="absolute h-1.5 w-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-content-tertiary/40"
                style={{ left: `${x * 100}%`, top: `${(1 - y) * 100}%` }}
              />
            ))}
          </div>
        )}
        {cellRows}
      </div>
    </div>
  );
}

interface ShapeCellProps {
  readonly col: number;
  readonly row: number;
  readonly cols: number;
  readonly rows: number;
  readonly filled: boolean;
  readonly fillColor: string;
  readonly borderColor: string;
  readonly ariaRowIndex: number;
  readonly ariaColIndex: number;
  readonly ariaLabel: string;
  readonly onPointerDown: (e: PointerEvent<HTMLButtonElement>, col: number, row: number) => void;
  readonly onKeyDown: (e: KeyboardEvent<HTMLButtonElement>, col: number, row: number) => void;
}

function ShapeCell({
  col,
  row,
  cols,
  rows,
  filled,
  fillColor,
  borderColor,
  ariaRowIndex,
  ariaColIndex,
  ariaLabel,
  onPointerDown,
  onKeyDown,
}: ShapeCellProps) {
  // Outer grid corners only — interior cells draw no rounding, so merged
  // filled runs appear as one continuous shape.
  const CR = 4;
  const isAtTop = row === rows - 1;
  const isAtBottom = row === 0;
  const isAtLeft = col === 0;
  const isAtRight = col === cols - 1;
  const tl = isAtTop && isAtLeft ? CR : 0;
  const tr = isAtTop && isAtRight ? CR : 0;
  const br = isAtBottom && isAtRight ? CR : 0;
  const bl = isAtBottom && isAtLeft ? CR : 0;

  // Shared compartment-grid pattern: directional inset box-shadow draws
  // only the right and bottom edge of each cell, plus the top edge at the
  // grid's outer top and the left edge at the grid's outer left. This way
  // adjacent filled cells share one seamless boundary.
  const W = 2;
  const stroke = filled ? borderColor : 'var(--color-stroke-subtle)';
  const shadowParts: string[] = [`inset -${W}px 0 0 0 ${stroke}`, `inset 0 -${W}px 0 0 ${stroke}`];
  if (isAtTop) shadowParts.push(`inset 0 ${W}px 0 0 ${stroke}`);
  if (isAtLeft) shadowParts.push(`inset ${W}px 0 0 0 ${stroke}`);

  return (
    <Button
      type="button"
      variant="ghost"
      data-bin-cell=""
      role="gridcell"
      aria-rowindex={ariaRowIndex}
      aria-colindex={ariaColIndex}
      aria-selected={filled}
      aria-label={ariaLabel}
      data-col={col}
      data-row={row}
      onPointerDown={(e) => {
        e.preventDefault();
        onPointerDown(e, col, row);
      }}
      onKeyDown={(e) => onKeyDown(e, col, row)}
      // The cell is a bare colour swatch that must fill its grid track, so it
      // takes no padding. `min-w-0`/`min-h-0` override a grid item's default
      // `min-*: auto`, whose min-content floor (the design-system Button's own
      // padding) otherwise stops each 1fr column from shrinking — so a half-grid
      // footprint's doubled column count overflowed the card and clipped the
      // rightmost cells (#4271).
      className="relative min-h-0 min-w-0 p-0 transition-colors"
      style={{
        backgroundColor: filled ? fillColor : 'var(--color-surface)',
        borderRadius: `${tl}px ${tr}px ${br}px ${bl}px`,
        boxShadow: shadowParts.join(', '),
        cursor: 'crosshair',
      }}
    />
  );
}
