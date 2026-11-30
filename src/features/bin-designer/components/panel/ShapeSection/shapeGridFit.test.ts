import { describe, it, expect } from 'vitest';
import {
  fitShapeGrid,
  SHAPE_GRID_CHROME_PX,
  SHAPE_GRID_MAX_WIDTH_PX,
  SHAPE_GRID_MIN_CELL_PX,
  SHAPE_GRID_PANEL_RESERVE_PX,
  type ShapeGridSpace,
} from './shapeGridFit';

// The default panel's frame width and panel height at each screen size.
const DESKTOP_1280x800: ShapeGridSpace = {
  frameWidth: 287,
  panelHeight: 705,
  coarsePointer: false,
};
const DESKTOP_1440x900: ShapeGridSpace = {
  frameWidth: 287,
  panelHeight: 805,
  coarsePointer: false,
};
const PHONE_390x844: ShapeGridSpace = { frameWidth: 366, panelHeight: 383, coarsePointer: true };

/** Every bin side from 0.5u to 16u, at the cell counts the editor shows. */
function allGrids(): Array<[number, number]> {
  const sides: number[] = [];
  for (let units = 0.5; units <= 16; units += 0.5) sides.push(units);
  const grids: Array<[number, number]> = [];
  for (const w of sides) {
    for (const d of sides) {
      grids.push([w * 2, d * 2]);
      if (Number.isInteger(w) && Number.isInteger(d)) grids.push([w, d]);
    }
  }
  return grids;
}

describe('fitShapeGrid', () => {
  it('keeps cells square: the card is the cells plus its chrome on both axes', () => {
    const fit = fitShapeGrid(9, 24, DESKTOP_1280x800);
    expect(fit.widthPx).toBe(9 * fit.cellPx + SHAPE_GRID_CHROME_PX);
    expect(fit.heightPx).toBe(24 * fit.cellPx + SHAPE_GRID_CHROME_PX);
  });

  it('fits a 4.5 × 12 half-grid bin to the panel height instead of the width', () => {
    const fit = fitShapeGrid(9, 24, DESKTOP_1280x800);
    expect(fit.heightPx).toBeLessThanOrEqual(705 - SHAPE_GRID_PANEL_RESERVE_PX);
    expect(fit.cellPx).toBe(23);
    expect(fit.widthPx).toBeLessThan(287);
  });

  it('fills the frame width with a small grid', () => {
    expect(fitShapeGrid(4, 4, DESKTOP_1440x900)).toEqual({
      cellPx: 66,
      widthPx: 284,
      heightPx: 284,
    });
  });

  it('stops a small grid on a wide panel at the card width cap', () => {
    const fit = fitShapeGrid(2, 2, { ...DESKTOP_1440x900, frameWidth: 447 });
    expect(fit.widthPx).toBe(SHAPE_GRID_MAX_WIDTH_PX);
  });

  it('holds a 16-wide half-grid bin at the minimum cell size, wider than the frame', () => {
    const fit = fitShapeGrid(32, 32, DESKTOP_1280x800);
    expect(fit.cellPx).toBe(SHAPE_GRID_MIN_CELL_PX);
    expect(fit.widthPx).toBeGreaterThan(DESKTOP_1280x800.frameWidth);
  });

  it('shows a minimum-size grid in full on a panel widened to make room for it', () => {
    const fit = fitShapeGrid(32, 32, { ...DESKTOP_1280x800, frameWidth: 447 });
    expect(fit.cellPx).toBe(SHAPE_GRID_MIN_CELL_PX);
    expect(fit.widthPx).toBeLessThanOrEqual(447);
  });

  it('sizes a width-bound grid by width when the panel height is not known yet', () => {
    const fit = fitShapeGrid(9, 24, {
      frameWidth: SHAPE_GRID_MAX_WIDTH_PX,
      panelHeight: Number.POSITIVE_INFINITY,
      coarsePointer: false,
    });
    expect(fit.widthPx).toBe(SHAPE_GRID_MAX_WIDTH_PX - 3);
    expect(Number.isFinite(fit.heightPx)).toBe(true);
  });

  it.each([
    ['1280 × 800', DESKTOP_1280x800],
    ['1440 × 900', DESKTOP_1440x900],
  ])('at %s, every bin fits the panel height with cells at or above the minimum', (_, space) => {
    for (const [cols, rows] of allGrids()) {
      const fit = fitShapeGrid(cols, rows, space);
      expect(fit.cellPx).toBeGreaterThanOrEqual(SHAPE_GRID_MIN_CELL_PX);
      expect(fit.heightPx).toBeLessThanOrEqual(space.panelHeight - SHAPE_GRID_PANEL_RESERVE_PX);
    }
  });

  it('on a 390 px phone, every bin fits the frame and the panel, so no touch needs to scroll it', () => {
    for (const [cols, rows] of allGrids()) {
      const fit = fitShapeGrid(cols, rows, PHONE_390x844);
      expect(fit.cellPx).toBeGreaterThanOrEqual(1);
      expect(fit.widthPx).toBeLessThanOrEqual(PHONE_390x844.frameWidth);
      expect(fit.heightPx).toBeLessThanOrEqual(
        PHONE_390x844.panelHeight - SHAPE_GRID_PANEL_RESERVE_PX
      );
    }
  });

  it('never sizes a cell below one pixel in a frame too small for the chrome', () => {
    const fit = fitShapeGrid(32, 32, { frameWidth: 10, panelHeight: 50, coarsePointer: true });
    expect(fit.cellPx).toBe(1);
  });
});
