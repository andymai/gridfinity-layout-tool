import { beforeEach, describe, expect, it } from 'vitest';
import { binId, gridUnits } from '@/core/types';
import { createTestBin, createTestLayout, resetAllStores } from '@/test/testUtils';
import { binDesignMaker } from './binDesignMaker';

beforeEach(() => {
  localStorage.clear();
  resetAllStores();
});

describe('binDesignMaker', () => {
  it('counts the bins of each design', () => {
    const bin = (id: string, x: number, width: number) =>
      createTestBin({ id: binId(id), x: gridUnits(x), width: gridUnits(width) });
    const bins = [bin('a', 0, 2), bin('b', 2, 2), bin('c', 4, 1)];
    const { designs, left } = binDesignMaker.plan(createTestLayout({ bins }));
    expect(designs.map(({ width, bins: count }) => [width, count])).toEqual([
      [2, 2],
      [1, 1],
    ]);
    expect(left).toBe(0);
  });
});
