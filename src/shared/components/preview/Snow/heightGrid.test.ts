import { describe, expect, it } from 'vitest';
import type { Grid } from './heightGrid';
import { cellAt, drawHeights, EMPTY, heightGrid, spreadDistance, xOf, yOf } from './heightGrid';

const GRID: Grid = { cell: 1, nx: 5, ny: 5, ox: 0, oy: 0 };
const square = (z: number): number[] => [1, 1, z, 3, 1, z, 3, 3, z, 1, 1, z, 3, 3, z, 1, 3, z];

describe('drawHeights', () => {
  it('keeps the highest surface, without a gap where triangles meet', () => {
    const top = drawHeights(Float32Array.from([...square(7), ...square(2)]), GRID);
    expect([...top].filter((z) => z === 7)).toHaveLength(9);
    expect(top[cellAt(GRID, 0, 0)]).toBe(EMPTY);
  });

  it('follows a slope', () => {
    const top = drawHeights(Float32Array.of(0, 0, 0, 4, 0, 4, 0, 4, 0), GRID);
    expect(top[cellAt(GRID, 2, 1)]).toBeCloseTo(2);
  });
});

describe('heightGrid', () => {
  it('has an empty edge round the model', () => {
    const grid = heightGrid(Float32Array.from(square(5)), 0.5);
    if (!grid) throw new Error('no grid');
    const rim = [...grid.top.keys()].filter((k) => {
      const [i, j] = [k % grid.nx, Math.floor(k / grid.nx)];
      return i === 0 || j === 0 || i === grid.nx - 1 || j === grid.ny - 1;
    });
    expect(rim.every((k) => grid.top[k] === EMPTY)).toBe(true);
    expect(grid.center).toEqual([2, 2]);
    expect(grid.half).toEqual([1, 1]);
  });

  it('has coarser cells for a large model, and none for no model', () => {
    const large = Float32Array.from(square(5), (n) => n * 125);
    expect(heightGrid(large, 0.5)?.cell).toBeCloseTo(1);
    expect(heightGrid(new Float32Array(0), 0.5)).toBeNull();
  });
});

it('finds the cell of a place, and the place of a cell', () => {
  const k = cellAt(GRID, 3.2, 1.9);
  expect([xOf(GRID, k), yOf(GRID, k)]).toEqual([3, 2]);
  expect(cellAt(GRID, -1, 2)).toBe(-1);
  expect(cellAt(GRID, 2, 5)).toBe(-1);
});

it('spreads a distance both ways, but not where cells do not join', () => {
  const distance = new Float32Array(25).fill(Infinity);
  distance[12] = 0;
  const row = (k: number): number => Math.floor(k / 5);
  spreadDistance(distance, GRID, (a, b) => row(a) < 4 && row(b) < 4);
  expect(distance[10]).toBeCloseTo(2);
  expect(distance[14]).toBeCloseTo(2);
  expect(distance[6]).toBeCloseTo(Math.SQRT2);
  expect(distance[22]).toBe(Infinity);
});
