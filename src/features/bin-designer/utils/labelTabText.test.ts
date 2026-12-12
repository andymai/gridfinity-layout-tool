import { describe, it, expect } from 'vitest';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants';
import type { BinParams } from '@/features/bin-designer/types';
import { labelTabTextFill } from './labelTabText';

const grid: BinParams = {
  ...DEFAULT_BIN_PARAMS,
  compartments: {
    ...DEFAULT_BIN_PARAMS.compartments,
    cols: 2,
    rows: 2,
    cells: [0, 1, 2, 3],
    compartmentTexts: ['A', ' ', '', 'D'],
  },
  label: { ...DEFAULT_BIN_PARAMS.label, enabled: true, rowTexts: ['Row'] },
};

describe('labelTabTextFill', () => {
  it('counts one caption per compartment, ignoring blank ones', () => {
    expect(labelTabTextFill(grid, undefined)).toEqual({ filled: 2, total: 4 });
  });

  it('counts one caption per spanning row when the tabs span rows', () => {
    const spanning = { ...grid, label: { ...grid.label, span: true } };
    expect(labelTabTextFill(spanning, undefined)).toEqual({ filled: 1, total: 2 });
  });
});
