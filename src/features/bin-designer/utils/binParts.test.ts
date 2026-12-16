import { describe, expect, it } from 'vitest';
import { DEFAULT_BIN_PARAMS } from '../constants/defaults';
import type { BinParams } from '../types';
import { binCompanions } from './binParts';

const { base, lid, slide, slotConfig } = DEFAULT_BIN_PARAMS;

describe('binCompanions', () => {
  it.each<[string[], Partial<BinParams>]>([
    [[], {}],
    [['lid'], { base: { ...base, stackingLip: true }, lid: { ...lid, enabled: true } }],
    [['feet'], { base: { ...base, feet: 'detachable' } }],
    [['slide-tray'], { slide: { ...slide, enabled: true } }],
    [
      ['dividers'],
      { style: 'slotted', slotConfig: { ...slotConfig, x: { ...slotConfig.x, enabled: true } } },
    ],
    [
      ['dividers'],
      {
        style: 'slotted',
        slotConfig: {
          ...slotConfig,
          x: { ...slotConfig.x, enabled: false },
          y: { ...slotConfig.y, enabled: false },
          layout: 'custom',
          customGrid: { cols: 2, rows: 1, cells: [0, 1] },
        },
      },
    ],
  ])('lists %j', (parts, params) => {
    expect(binCompanions({ ...DEFAULT_BIN_PARAMS, ...params })).toEqual(parts);
  });
});
