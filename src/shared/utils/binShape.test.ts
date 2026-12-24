import { describe, expect, it } from 'vitest';
import type { BinCellMask, SlantSide } from '@/core/types';
import {
  footprintArea,
  footprintContains,
  footprintRects,
  isShapedFootprint,
  placedCellMask,
  wellFormedCellMask,
  type Footprint,
} from './binShape';
import { footprintsOverlap } from './collision';
import { oppositeSide, sideInPlacement } from './placementTurn';

/** Rows drawn top (back) first, as they read on screen; `#` is a filled half cell. */
function mask(...rowsBackFirst: string[]): BinCellMask {
  const cells = [...rowsBackFirst]
    .reverse()
    .flatMap((row) => row.split('').map((ch): 0 | 1 => (ch === '#' ? 1 : 0)));
  return { cols: rowsBackFirst[0].length, rows: rowsBackFirst.length, cells };
}

/** The sides of the bin that its one empty cell touches. */
function emptyCorner(m: BinCellMask): SlantSide[] {
  const i = m.cells.indexOf(0);
  const c = i % m.cols;
  const r = Math.floor(i / m.cols);
  const sides: SlantSide[] = [];
  if (c === 0) sides.push('left');
  if (c === m.cols - 1) sides.push('right');
  if (r === 0) sides.push('front');
  if (r === m.rows - 1) sides.push('back');
  return sides.sort();
}

// A 2u × 1u design whose back right half cell is left out.
const NOTCHED = mask('###.', '####');
const NOTCH: SlantSide[] = ['back', 'right'];

const at = (fp: Partial<Footprint>): Footprint => ({ x: 0, y: 0, width: 2, depth: 1, ...fp });

describe('placedCellMask', () => {
  it('reads a plain rectangle where the mask does not apply', () => {
    expect(placedCellMask(at({}))).toBeUndefined();
    expect(placedCellMask(at({ cellMask: mask('####', '####') }))).toBeUndefined();
    expect(placedCellMask(at({ cellMask: mask('#..#', '#..#') }))).toBeUndefined();
    expect(placedCellMask(at({ width: 3, cellMask: NOTCHED }))).toBeUndefined();
  });

  it('keeps the design frame when the bin stands as drawn', () => {
    expect(emptyCorner(placedCellMask(at({ cellMask: NOTCHED })) ?? NOTCHED)).toEqual(NOTCH);
  });

  it('turns the shape the way a turned design faces in the drawer', () => {
    const turned = (sides: SlantSide[]): SlantSide[] => sides.map(sideInPlacement).sort();
    const half = (sides: SlantSide[]): SlantSide[] => sides.map(oppositeSide).sort();
    const cases: [Partial<Footprint>, SlantSide[]][] = [
      [{ halfTurned: true }, half(NOTCH)],
      [{ width: 1, depth: 2 }, turned(NOTCH)],
      [{ width: 1, depth: 2, halfTurned: true }, half(turned(NOTCH))],
    ];
    for (const [placement, expected] of cases) {
      const placed = placedCellMask(at({ ...placement, cellMask: NOTCHED }));
      expect(placed, JSON.stringify(placement)).toBeDefined();
      if (!placed) continue;
      expect(placed.cols).toBe((placement.width ?? 2) * 2);
      expect(emptyCorner(placed), JSON.stringify(placement)).toEqual(expected);
    }
  });
});

describe('footprintRects', () => {
  it('covers each filled cell of a shape exactly once', () => {
    const shape = mask('##..', '##..', '####', '####', '#...', '####');
    const fp = { x: 3, y: 1.5, width: 2, depth: 3, cellMask: shape };
    const rects = footprintRects(fp);
    for (let r = 0; r < shape.rows; r++) {
      for (let c = 0; c < shape.cols; c++) {
        const cx = fp.x + c * 0.5 + 0.25;
        const cy = fp.y + r * 0.5 + 0.25;
        const hits = rects.filter(
          (q) => cx > q.x && cx < q.x + q.width && cy > q.y && cy < q.y + q.depth
        ).length;
        expect(hits, `cell ${c},${r}`).toBe(shape.cells[r * shape.cols + c]);
      }
    }
  });

  it('is the whole footprint for a plain bin', () => {
    expect(footprintRects({ x: 1, y: 2, width: 3, depth: 4 })).toEqual([
      { x: 1, y: 2, width: 3, depth: 4 },
    ]);
  });
});

describe('footprintsOverlap with a custom shape', () => {
  // 2u × 2u with its back right grid unit left out.
  const L = { x: 2, y: 2, width: 2, depth: 2, cellMask: mask('##..', '##..', '####', '####') };

  it('lets another footprint stand in the cells the shape leaves empty', () => {
    expect(footprintsOverlap(L, { x: 3, y: 3, width: 1, depth: 1 })).toBe(false);
    expect(footprintsOverlap({ x: 3, y: 3, width: 2, depth: 2 }, L)).toBe(false);
  });

  it('still meets a footprint that reaches one of its cells', () => {
    expect(footprintsOverlap(L, { x: 2.5, y: 3, width: 1, depth: 1 })).toBe(true);
    expect(footprintsOverlap(L, { x: 3, y: 2.5, width: 1, depth: 1 })).toBe(true);
  });

  it('meets another shape only where both have cells', () => {
    const turned = { ...L, x: 3, y: 3, halfTurned: true };
    expect(footprintsOverlap(L, turned)).toBe(false);
    expect(footprintsOverlap(L, { ...turned, x: 2.5, y: 2.5 })).toBe(true);
  });
});

describe('wellFormedCellMask', () => {
  it('keeps a valid shape as a copy', () => {
    const kept = wellFormedCellMask(NOTCHED);
    expect(kept).toEqual(NOTCHED);
    expect(kept?.cells).not.toBe(NOTCHED.cells);
  });

  it('drops a mask that is full, empty, split, malformed or the wrong length', () => {
    for (const value of [
      mask('####'),
      mask('....'),
      mask('#..#'),
      { cols: 2, rows: 1, cells: [1, 2] },
      { cols: 1.5, rows: 1, cells: [1, 0] },
      { cols: 2, rows: 2, cells: [1, 0] },
      'mask',
      null,
    ]) {
      expect(wellFormedCellMask(value), JSON.stringify(value)).toBeUndefined();
    }
  });
});

describe('isShapedFootprint', () => {
  it('is true only while the footprint fits the mask', () => {
    expect(isShapedFootprint(at({ cellMask: NOTCHED }))).toBe(true);
    expect(isShapedFootprint(at({ width: 4, cellMask: NOTCHED }))).toBe(false);
  });

  it.each([
    ['a string', 'L'],
    ['a count as text', { ...NOTCHED, cols: String(NOTCHED.cols) }],
    ['cells that are not a list', { ...NOTCHED, cells: '1101' }],
    ['too few cells', { ...NOTCHED, cells: NOTCHED.cells.slice(1) }],
    ['a huge grid', { cols: 1e9, rows: 1e9, cells: [] }],
  ])('treats %s as no shape, in each helper', (_, damaged) => {
    const bin = at({ cellMask: damaged as unknown as BinCellMask });
    expect(isShapedFootprint(bin)).toBe(false);
    expect(footprintRects(bin)).toEqual([
      { x: bin.x, y: bin.y, width: bin.width, depth: bin.depth },
    ]);
    expect(footprintArea(bin)).toBe(bin.width * bin.depth);
  });
});

describe('footprintContains', () => {
  it('reads a point from the placed cells, and turns with the bin', () => {
    const fp = at({ x: 1, y: 1, cellMask: NOTCHED });
    expect(footprintContains(fp, 2.75, 1.75)).toBe(false);
    expect(footprintContains(fp, 1.25, 1.25)).toBe(true);
    expect(footprintContains({ ...fp, halfTurned: true }, 1.25, 1.25)).toBe(false);
    expect(footprintContains({ ...fp, halfTurned: true }, 2.75, 1.75)).toBe(true);
    expect(footprintContains(fp, 0.9, 1.5)).toBe(false);
    expect(footprintContains(at({ x: 1, y: 1 }), 2.75, 1.75)).toBe(true);
  });
});

describe('footprintArea', () => {
  // A 2x2 L: its back-right 1x1 unit is empty.
  const L: BinCellMask = {
    cols: 4,
    rows: 4,
    cells: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 1, 1, 0, 0],
  };

  it('counts the cells of a shape, however it stands', () => {
    expect(footprintArea({ width: 2, depth: 2 })).toBe(4);
    expect(footprintArea({ width: 2, depth: 2, cellMask: L })).toBe(3);
    expect(footprintArea({ width: 2, depth: 2, cellMask: L, halfTurned: true })).toBe(3);
  });

  it('counts the rectangle when the shape does not fit the footprint', () => {
    expect(footprintArea({ width: 3, depth: 2, cellMask: L })).toBe(6);
  });
});
