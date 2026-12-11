import { describe, expect, it } from 'vitest';
import { designId, gridUnits } from '@/core/types';
import type { Bin, DesignId } from '@/core/types';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants/defaults';
import type { BinParams } from '@/shared/types/bin';
import { createTestBin } from '@/test/testUtils';
import { countBinExports } from './placedBinExport';

const CONTEXT = { drawer: { width: gridUnits(5), depth: gridUnits(4) }, baseplate: undefined };
const SOCKET: BinParams = {
  ...DEFAULT_BIN_PARAMS,
  width: 1,
  depth: 1,
  label: { ...DEFAULT_BIN_PARAMS.label, enabled: true, mode: 'socket' },
};
const TEXT: BinParams = {
  ...SOCKET,
  label: { ...DEFAULT_BIN_PARAMS.label, enabled: true, mode: 'text' },
};

const at = (x: number, design: string, more: Partial<Bin> = {}): Bin =>
  createTestBin({ x: gridUnits(x), linkedDesignId: designId(design), ...more });

describe('countBinExports', () => {
  const paramsOf =
    (designs: Record<string, BinParams>) =>
    (id: DesignId): BinParams | null =>
      designs[id] ?? null;

  it('counts one file for the bins of a design that print alike', () => {
    const bins = [at(0, 'a', { label: 'Screws' }), at(1, 'a', { label: 'Bolts' })];
    expect(countBinExports(bins, paramsOf({ a: SOCKET }), CONTEXT)).toBe(1);
  });

  it('counts a file for each caption that reaches the mesh', () => {
    const bins = [at(0, 'a', { label: 'Screws' }), at(1, 'a', { label: 'Bolts' })];
    expect(countBinExports(bins, paramsOf({ a: TEXT }), CONTEXT)).toBe(2);
  });

  it('leaves out unlinked bins, missing designs and the rest half of a pair', () => {
    const bins = [
      createTestBin({ x: gridUnits(0) }),
      at(1, 'gone'),
      at(2, 'a'),
      at(3, 'a', { pairRole: 'rest', label: 'Other' }),
    ];
    expect(countBinExports(bins, paramsOf({ a: TEXT }), CONTEXT)).toBe(1);
  });
});
