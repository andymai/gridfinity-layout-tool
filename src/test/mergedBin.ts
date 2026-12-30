import { DEFAULT_BIN_PARAMS, DEFAULT_SPLIT_CONNECTOR_CONFIG } from '@/shared/constants/bin';
import type { BinParams, DividerOverride } from '@/shared/types/bin';

const FRONT_ROW = [0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 1];
const BACK_ROW = [2, 2, 2, 3, 3, 3, 3, 3, 3, 3, 3, 3];

const shifted = (compartmentA: number, compartmentB: number, offset: number): DividerOverride => ({
  compartmentA,
  compartmentB,
  offsetStart: offset,
  offsetEnd: offset,
});

export const UNEVEN_MERGED_BIN: BinParams = {
  ...DEFAULT_BIN_PARAMS,
  width: 12,
  depth: 9.5,
  height: 3,
  gridUnitMmY: DEFAULT_BIN_PARAMS.gridUnitMm,
  compartments: {
    cols: 12,
    rows: 11,
    cells: Array.from({ length: 11 }, (_, row) => (row < 4 ? FRONT_ROW : BACK_ROW)).flat(),
    thickness: 1.2,
    dividerOverrides: [
      shifted(0, 2, 1.895),
      shifted(0, 3, 1.895),
      shifted(1, 3, 1.895),
      shifted(2, 3, 20.879),
    ],
  },
  splitConnectors: { ...DEFAULT_SPLIT_CONNECTOR_CONFIG, enabled: true, wallConnector: 'key' },
};
