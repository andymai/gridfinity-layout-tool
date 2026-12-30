import { describe, expect, it } from 'vitest';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants';
import type { BinParams } from '@/features/bin-designer/types';
import { formatMeasuredSizes } from '@/agent/contract/measuredSizes';
import { formatReadMyDesign } from '@/agent/contract';
import { summarizeDesign } from './designs';
import { measuredSizesOf } from './sizes';

const tabbed: BinParams = {
  ...DEFAULT_BIN_PARAMS,
  compartments: { ...DEFAULT_BIN_PARAMS.compartments, cols: 2, rows: 1, cells: [0, 1] },
  label: { ...DEFAULT_BIN_PARAMS.label, enabled: true },
};

describe('measuredSizesOf', () => {
  it('gives the sizes of a 2 x 2 x 3 bin with dividers and tabs, rounded to 0.01 mm', () => {
    expect(measuredSizesOf(tabbed)).toEqual({
      outer: { width: 83.5, depth: 83.5, cornerRadius: 3.75, lean: null },
      cavity: { width: 81.1, depth: 81.1, height: 14, cornerRadius: 2.55 },
      tops: {
        floor: 7,
        raisedFloors: null,
        dividers: 20.3,
        tabs: 20.3,
        tabRims: null,
        wall: 21,
        lip: 25.4,
      },
      lid: null,
    });
  });

  it('answers whether the tabs sit flush with the dividers', () => {
    const sizes = measuredSizesOf(tabbed);
    if (sizes === undefined) throw new Error('no sizes');
    const lines = formatMeasuredSizes(sizes);
    expect(lines.join('\n')).toContain(
      'dividers 20.3, label tab shelves 20.3, walls 21, stacking lip 25.4'
    );
  });

  it('gives the lid of a bin that has one', () => {
    const lidded = { ...DEFAULT_BIN_PARAMS, lid: { ...DEFAULT_BIN_PARAMS.lid, enabled: true } };
    expect(measuredSizesOf(lidded)?.lid).toEqual({
      width: 83.5,
      depth: 83.5,
      cornerRadius: 3.75,
      plateThickness: 0.8,
      aboveLip: 2.09,
    });
  });

  it('gives nothing for settings that make no bin', () => {
    expect(measuredSizesOf(undefined)).toBeUndefined();
    expect(measuredSizesOf({ width: 2, height: 9 })).toBeUndefined();
    expect(measuredSizesOf({ ...DEFAULT_BIN_PARAMS, width: Number.NaN })).toBeUndefined();
    expect(measuredSizesOf({ ...DEFAULT_BIN_PARAMS, wallThickness: 'thick' })).toBeUndefined();
  });

  it('goes with the design read, for an open design and a saved one', () => {
    for (const open of [true, false]) {
      const data = summarizeDesign(
        { id: 'tray', name: 'Tray', params: tabbed },
        { open, layout: null }
      );
      expect(data.sizes?.tops.dividers).toBe(20.3);
      expect(formatReadMyDesign({ design: data, missing: null })).toContain(
        'Measured sizes, in mm, from the numbers that the build uses.'
      );
    }
  });
});
