import { beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import { binId, gridUnits, mm } from '@/core/types';
import type { Bin } from '@/core/types';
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

  it('gives another key when the same sizes need other designs, or other bins take them', () => {
    const keyOf = (id: string, x: number, over: Partial<Bin> = {}): string => {
      const layout = createTestLayout({
        bins: [createTestBin({ id: binId(id), x: gridUnits(x), ...over })],
      });
      return binDesignMaker.plan({
        ...layout,
        drawer: { ...layout.drawer, width: gridUnits(4) },
        baseplateParams: {
          ...DEFAULT_BASEPLATE_PARAMS,
          paddingLeft: mm(5),
          paddingRight: mm(5),
        },
      }).key;
    };
    const west = keyOf('a', 0, { extendToMargin: true });
    expect(keyOf('a', 0, { extendToMargin: true, label: 'Screws' })).toBe(west);
    expect(keyOf('a', 3, { extendToMargin: true })).not.toBe(west);
    expect(keyOf('a', 0)).not.toBe(west);
    expect(keyOf('b', 0, { extendToMargin: true })).not.toBe(west);
  });
});
