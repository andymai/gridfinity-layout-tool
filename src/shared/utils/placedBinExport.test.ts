import { describe, expect, it } from 'vitest';
import { designId, gridUnits, heightUnits } from '@/core/types';
import type { Bin, DesignId } from '@/core/types';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import type { BinParams } from '@/shared/types/bin';
import { createTestBin } from '@/test/testUtils';
import { countBinExports, placedBinExport } from './placedBinExport';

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

describe('placedBinExport with a draft margin taper', () => {
  // A flat base has no socket: the whole 42 mm of a 6U bin leans, and
  // 42 * tan 5° = 3.67. The layout alone takes the standard socket, 3.26.
  const FLAT: BinParams = {
    ...DEFAULT_BIN_PARAMS,
    width: 1,
    depth: 1,
    height: 6,
    base: { ...DEFAULT_BIN_PARAMS.base, style: 'flat' },
  };
  const leaning = (more: Partial<Bin> = {}): Bin =>
    at(0, 'd1', {
      y: gridUnits(1),
      height: heightUnits(6),
      extendToMargin: true,
      marginTaper: { profile: 'draft', bandHeight: 0, enabled: true, angleDeg: 5 },
      ...more,
    });

  it('leans the wall the bin abuts over the wall the design builds', () => {
    const { params } = placedBinExport(leaning(), FLAT, CONTEXT);
    expect(params.overhang?.taper).toMatchObject({
      profile: 'draft',
      left: 3.67,
      right: 0,
      angleDeg: { left: 5, right: 0, front: 0, back: 0 },
    });
    expect(params.overhang?.left).toBe(3.67);
  });

  it('leans the design side that faces the drawer wall on a half-turned bin', () => {
    const { params } = placedBinExport(leaning({ halfTurned: true }), FLAT, CONTEXT);
    expect(params.overhang?.taper).toMatchObject({
      left: 0,
      right: 3.67,
      angleDeg: { left: 0, right: 5, front: 0, back: 0 },
    });
    expect(params.overhang?.right).toBe(3.67);
  });
});
