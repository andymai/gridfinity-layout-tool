/** The card's `p-2` padding plus its `border-2` border, on both sides of one axis. */
export const SHAPE_GRID_CHROME_PX = 20;

/** A small grid on a wide panel stops at this width instead of filling it. */
export const SHAPE_GRID_MAX_WIDTH_PX = 320;

/**
 * Below this a mouse click can land on the next cell, so the grid stops
 * shrinking and its frame scrolls sideways instead.
 */
export const SHAPE_GRID_MIN_CELL_PX = 12;

/**
 * Panel height kept free for the sticky group header, the presets row and the
 * help line above the grid, so the whole editor shows at once.
 */
export const SHAPE_GRID_PANEL_RESERVE_PX = 120;

export interface ShapeGridSpace {
  readonly frameWidth: number;
  /** Visible height of the panel that scrolls the grid. */
  readonly panelHeight: number;
  /**
   * The grid takes every touch (`touch-action: none`), so a finger could not
   * scroll a grid larger than its space: on a touch screen it always fits.
   */
  readonly coarsePointer: boolean;
}

export interface ShapeGridFit {
  readonly cellPx: number;
  readonly widthPx: number;
  readonly heightPx: number;
}

/**
 * Size a `cols × rows` grid of square cells to its frame's width and its
 * panel's height. Cells are whole pixels so the inset borders stay crisp.
 */
export function fitShapeGrid(cols: number, rows: number, space: ShapeGridSpace): ShapeGridFit {
  const fitWidth = Math.min(space.frameWidth, SHAPE_GRID_MAX_WIDTH_PX) - SHAPE_GRID_CHROME_PX;
  const fitHeight = space.panelHeight - SHAPE_GRID_PANEL_RESERVE_PX - SHAPE_GRID_CHROME_PX;
  const fitted = Math.floor(Math.min(fitWidth / cols, fitHeight / rows));
  const cellPx = Math.max(
    1,
    space.coarsePointer ? fitted : Math.max(SHAPE_GRID_MIN_CELL_PX, fitted)
  );
  return {
    cellPx,
    widthPx: cols * cellPx + SHAPE_GRID_CHROME_PX,
    heightPx: rows * cellPx + SHAPE_GRID_CHROME_PX,
  };
}
