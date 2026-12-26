import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_BIN_PARAMS } from '../constants/defaults';
import type { BinParams } from '../types';
import { binCompanions, exportSplitParts, printsLooseParts } from './binParts';

const { base, label, lid, slide, slotConfig } = DEFAULT_BIN_PARAMS;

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

describe('exportSplitParts', () => {
  const split = {
    cutPlanesX: [42],
    cutPlanesY: [],
    printBed: { widthMm: 220, depthMm: 220 },
  };
  const body = { data: new ArrayBuffer(8), label: 'A1', col: 0, row: 0 };
  const lidPiece = { data: new ArrayBuffer(4), label: 'lid' };
  const makeBridge = () => ({
    exportSplitBin: vi.fn(async () => ({ pieces: [body] })),
    exportCombined: vi.fn(async () => ({ pieces: [lidPiece], format: 'stl' as const })),
  });

  it('asks for the parts besides the bin, which the split already has', async () => {
    const bridge = makeBridge();
    const lidded = {
      ...DEFAULT_BIN_PARAMS,
      base: { ...base, stackingLip: true },
      lid: { ...lid, enabled: true },
    };

    const parts = await exportSplitParts(bridge, lidded, split, 0.4, 'stl');

    expect(bridge.exportCombined).toHaveBeenCalledWith(lidded, 'stl', {
      only: 'companions',
      bedFit: { printBed: split.printBed, nozzleSizeMm: 0.4 },
    });
    expect(parts).toMatchObject({ binPieces: [body], companionPieces: [lidPiece] });
  });

  it('asks for nothing more when the bin has no other part', async () => {
    const bridge = makeBridge();
    const parts = await exportSplitParts(bridge, DEFAULT_BIN_PARAMS, split, 0.4, 'stl');
    expect(bridge.exportCombined).not.toHaveBeenCalled();
    expect(parts.companionPieces).toEqual([]);
  });
});

describe('printsLooseParts', () => {
  it.each<[string, boolean, Partial<BinParams>]>([
    ['a plain bin', false, {}],
    ['a lid', true, { base: { ...base, stackingLip: true }, lid: { ...lid, enabled: true } }],
    ['label tabs in one piece', false, { label: { ...label, enabled: true } }],
    ['label plates', true, { label: { ...label, enabled: true, mode: 'socket' } }],
  ])('%s: %s', (_, loose, params) => {
    expect(printsLooseParts({ ...DEFAULT_BIN_PARAMS, ...params }, 0.4)).toBe(loose);
  });
});
