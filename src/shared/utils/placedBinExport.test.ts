import { describe, expect, it } from 'vitest';
import { designId, gridUnits, heightUnits, mm } from '@/core/types';
import type { Bin, DesignId } from '@/core/types';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import type { BinParams } from '@/shared/types/bin';
import { createTestBin } from '@/test/testUtils';
import { countBinExports, placedBinExport, placementKey } from './placedBinExport';
import type { PlacementLayout } from './placedBinExport';

const LAYOUT: PlacementLayout = {
  drawer: { width: gridUnits(5), depth: gridUnits(4) },
  gridUnitMm: mm(42),
  heightUnitMm: mm(7),
};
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
    expect(countBinExports(bins, paramsOf({ a: SOCKET }), LAYOUT)).toBe(1);
  });

  it('counts a file for each caption that reaches the mesh', () => {
    const bins = [at(0, 'a', { label: 'Screws' }), at(1, 'a', { label: 'Bolts' })];
    expect(countBinExports(bins, paramsOf({ a: TEXT }), LAYOUT)).toBe(2);
  });

  it('counts a file for each label that the floor text takes', () => {
    const surfaceText = { floorText: 'X', floorTextFromBin: true } as const;
    const floor = { ...DEFAULT_BIN_PARAMS, surfaceText };
    const labels = ['M3', 'M4', 'M3', '', 'X'];
    const bins = labels.map((label, x) => at(x, 'a', { label }));
    const placed = bins.map((bin) => placedBinExport(bin, floor, LAYOUT));
    expect(placed.map(({ params }) => params.surfaceText?.floorText)).toEqual([
      'M3',
      'M4',
      'M3',
      'X',
      'X',
    ]);
    expect(placed.map(({ caption }) => caption)).toEqual(['M3', 'M4', 'M3', null, null]);
    expect(countBinExports(bins, paramsOf({ a: floor }), LAYOUT)).toBe(3);
    const own = { ...DEFAULT_BIN_PARAMS, surfaceText: { floorText: 'X' } };
    expect(countBinExports(bins, paramsOf({ a: own }), LAYOUT)).toBe(1);
  });

  it('leaves out unlinked bins, missing designs and the rest half of a pair', () => {
    const bins = [
      createTestBin({ x: gridUnits(0) }),
      at(1, 'gone'),
      at(2, 'a'),
      at(3, 'a', { pairRole: 'rest', label: 'Other' }),
    ];
    expect(countBinExports(bins, paramsOf({ a: TEXT }), LAYOUT)).toBe(1);
  });
});

describe('placedBinExport on a non-square grid', () => {
  const OBLONG: PlacementLayout = { ...LAYOUT, gridUnitMm: mm(60), gridUnitMmY: mm(50) };
  const LONG: BinParams = { ...DEFAULT_BIN_PARAMS, width: 2, depth: 1 };
  const asDesigned = at(0, 'a', { width: gridUnits(2) });
  const turned = at(2, 'a', { depth: gridUnits(2) });

  it('gives a turned bin the size of the cells that it stands on', () => {
    const { params } = placedBinExport(turned, LONG, OBLONG);
    // Two cells of 50 mm along its own width, which stands along the drawer's depth.
    expect(params).toMatchObject({ width: 2, gridUnitMm: 50, depth: 1, gridUnitMmY: 60 });
  });

  it('does not take a caption for a turn', () => {
    const blank = { ...TEXT, width: 2 };
    const captioned = at(0, 'a', { width: gridUnits(2), label: 'turned' });
    expect(countBinExports([captioned, turned], () => blank, OBLONG)).toBe(2);
  });

  it('ships the turned bin as its own file, and one file on a square grid', () => {
    const bins = [asDesigned, turned];
    expect(countBinExports(bins, () => LONG, OBLONG)).toBe(2);
    expect(countBinExports(bins, () => LONG, LAYOUT)).toBe(1);
  });
});

describe('placedBinExport with a draft margin taper', () => {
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
    const { params } = placedBinExport(leaning(), FLAT, LAYOUT);
    expect(params.overhang?.taper).toMatchObject({
      profile: 'draft',
      left: 3.67,
      right: 0,
      angleDeg: { left: 5, right: 0, front: 0, back: 0 },
    });
    expect(params.overhang?.left).toBe(3.67);
  });

  it('keeps the own overhang of a base alone, which has no wall to lean', () => {
    const overhang = { enabled: true, left: 3, right: 0, front: 0, back: 0, feet: false };
    const base = { ...DEFAULT_BIN_PARAMS.base, tile: true };
    const placed = placedBinExport(leaning(), { ...FLAT, base, overhang }, LAYOUT);
    expect(placed.params.overhang).toEqual(overhang);
    expect(placed.placeFits).toEqual([]);
  });

  it('leans the design side that faces the drawer wall on a half-turned bin', () => {
    const { params } = placedBinExport(leaning({ halfTurned: true }), FLAT, LAYOUT);
    expect(params.overhang?.taper).toMatchObject({
      left: 0,
      right: 3.67,
      angleDeg: { left: 0, right: 5, front: 0, back: 0 },
    });
    expect(params.overhang?.right).toBe(3.67);
  });

  it('ships two leans as two files, though both reach the flare limit as designed', () => {
    const design: BinParams = { ...FLAT, heightUnitMm: 10 };
    const taper = (angleDeg: number): Bin['overhang'] => ({
      left: 42,
      right: 0,
      front: 0,
      back: 0,
      taper: {
        ...{ profile: 'draft', bandHeight: 0, enabled: true },
        ...{ left: 42, right: 0, front: 0, back: 0 },
        angleDeg: { left: angleDeg, right: 0, front: 0, back: 0 },
      },
    });
    const bins = [40, 45].map((deg) => at(1, 'd1', { overhang: taper(deg) }));
    const flares = bins.map((bin) => placedBinExport(bin, design, LAYOUT).params.overhang?.left);
    expect(flares).toEqual([35.24, 42]);
    expect(countBinExports(bins, () => design, LAYOUT)).toBe(2);
    expect(placementKey(bins[0], LAYOUT)).not.toBe(placementKey(bins[1], LAYOUT));
  });
});
