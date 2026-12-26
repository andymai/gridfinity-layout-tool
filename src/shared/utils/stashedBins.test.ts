import { describe, expect, it } from 'vitest';
import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import { STAGING_ID } from '@/core/constants';
import { binId, gridUnits, layerId } from '@/core/types';
import type { Bin, Layout } from '@/core/types';
import { createTestBin, createTestLayout } from '@/test/testUtils';
import { shortNameList, stashedBinNames } from './stashedBins';

const bin = (label: string, x: number, over: Partial<Bin> = {}): Bin =>
  createTestBin({
    id: binId(`bin-${x}-${label}`),
    label,
    x: gridUnits(x),
    y: gridUnits(0),
    width: gridUnits(1),
    depth: gridUnits(1),
    ...over,
  });

function layoutOf(bins: Bin[]): Layout {
  const layout = createTestLayout({ bins, baseplateParams: DEFAULT_BASEPLATE_PARAMS });
  return { ...layout, drawer: { ...layout.drawer, width: gridUnits(4.5), depth: gridUnits(4) } };
}
const params = DEFAULT_BASEPLATE_PARAMS;
const drawer = { width: gridUnits(4), depth: gridUnits(4) };

describe('stashedBinNames', () => {
  it('names the bins that the new size sends to the stash, by label or by size', () => {
    const layout = layoutOf([bin('Fits', 0), bin('Screws', 3.5), bin(' ', 3.5)]);
    expect(stashedBinNames(layout, { params, drawer })).toEqual(['Screws', '1 × 1']);
    expect(stashedBinNames(layout, { params, drawer: null })).toEqual([]);
  });

  it('leaves out a bin that is in the stash already, and changes nothing', () => {
    const layout = layoutOf([bin('Old', 3.5, { layerId: layerId(STAGING_ID) }), bin('New', 3.5)]);
    const before = structuredClone(layout);
    expect(stashedBinNames(layout, { params, drawer })).toEqual(['New']);
    expect(layout).toEqual(before);
  });
});

describe('shortNameList', () => {
  it('gives five names at most', () => {
    expect(shortNameList(['a', 'b'])).toBe('a, b');
    expect(shortNameList(['a', 'b', 'c', 'd', 'e', 'f'])).toBe('a, b, c, d, e…');
  });
});
