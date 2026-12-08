// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useLayoutStore, useSettingsStore } from '@/core/store';
import { designId, gridUnits, heightUnits, mm } from '@/core/types';
import { resetCustomBinsCache } from '@/features/bin-designer/hooks/useCustomBins';
import { upsertRegistryEntry } from '@/features/bin-designer/store/customBinRegistry';
// The shell composition root feeds the registry's split switches to the layout.
import '@/shell/registrations/LinkedRiseRegistration';
import { createTestBin } from '@/test/testUtils';
import { useBinBedCapacity } from './useBinBedCapacity';

const DESIGN = designId('long');

function registerDesign(splitToFitBed?: false): void {
  upsertRegistryEntry({
    id: DESIGN,
    name: 'Long',
    width: 8,
    depth: 1,
    height: 3,
    updatedAt: '2026-11-12T00:00:00.000Z',
    ...(splitToFitBed === false ? { splitToFitBed } : {}),
  });
}

const long = createTestBin({ width: gridUnits(8), depth: gridUnits(1) });

function capacityOf(bin: Parameters<ReturnType<typeof useBinBedCapacity>>[0]) {
  return renderHook(() => useBinBedCapacity()).result.current(bin);
}

describe('useBinBedCapacity', () => {
  beforeEach(() => {
    localStorage.clear();
    resetCustomBinsCache();
    useSettingsStore.getState().updateSetting('splitMode', 'equal');
    useLayoutStore.setState((s) => ({
      layout: {
        ...s.layout,
        printBedSize: mm(256),
        printBedDepth: undefined,
        gridUnitMm: mm(42),
      },
    }));
  });

  const EQUAL_HALVES = { widths: [4, 4], depths: [1] };

  it('cuts a bin with no design to the bed', () => {
    expect(capacityOf(long)).toEqual({ width: 6, depth: 6, pieces: EQUAL_HALVES });
  });

  it('cuts a linked bin whose design predates the switch', () => {
    registerDesign();
    expect(capacityOf({ ...long, linkedDesignId: DESIGN })).toEqual({
      width: 6,
      depth: 6,
      pieces: EQUAL_HALVES,
    });
  });

  it('cuts a linked bin along grid lines when its design does', () => {
    upsertRegistryEntry({
      id: DESIGN,
      name: 'Nine',
      width: 9,
      depth: 1,
      height: 3,
      updatedAt: '2026-12-06T00:00:00.000Z',
      splitGrid: { halfSockets: false, latticeX: 'grid', latticeY: 'grid', solid: false },
      splitMode: 'gridLines',
    });
    // 9 units is 378mm: too long for the 256mm bed even lying diagonally.
    const nine = { ...long, width: gridUnits(9), linkedDesignId: DESIGN };
    expect(capacityOf(nine).pieces).toEqual({ widths: [5, 4], depths: [1] });
    expect(capacityOf({ ...nine, linkedDesignId: undefined }).pieces).toEqual({
      widths: [4.5, 4.5],
      depths: [1],
    });
  });

  it('keeps a linked bin whole when its design turns splitting off', () => {
    registerDesign(false);
    expect(capacityOf({ ...long, linkedDesignId: DESIGN })).toEqual({
      width: 8,
      depth: 1,
      keptWhole: { width: 6, depth: 6 },
    });
  });

  it('cuts a bin that only its own overhang pushes past the bed, as the print list does', () => {
    const overhang = { left: 9, right: 9, front: 9, back: 9, enabled: true };
    const square = { ...long, width: gridUnits(6), depth: gridUnits(6), overhang };
    expect(capacityOf(square)).toEqual({
      width: 5.5,
      depth: 5.5,
      pieces: { widths: [3, 3], depths: [3, 3] },
    });
  });

  it('says nothing about a bin of that design that fits', () => {
    registerDesign(false);
    const short = { ...long, width: gridUnits(4), linkedDesignId: DESIGN };
    expect(capacityOf(short).keptWhole).toBeUndefined();
  });

  describe('a slanted bin', () => {
    // 6 units are 252 mm, which fits the bed. The top of the lean reaches further.
    const six = createTestBin({
      width: gridUnits(6),
      depth: gridUnits(6),
      height: heightUnits(6),
    });

    it('prints whole with its lean charged, as the print list keeps it and /check reads it', () => {
      expect(capacityOf(six)).toEqual({ width: 6, depth: 6 });
      expect(capacityOf({ ...six, slant: { angleDeg: 30, side: 'back' } })).toEqual({
        width: 6,
        depth: 6,
        keptWhole: { width: 6, depth: 5.5 },
        slanted: true,
      });
    });

    it('charges the lean on the side that it leans to', () => {
      const leaned = capacityOf({ ...six, slant: { angleDeg: 30, side: 'left' } });
      expect(leaned.keptWhole).toEqual({ width: 5.5, depth: 6 });
    });

    it('fits when the lean stays on the bed', () => {
      expect(capacityOf({ ...six, slant: { angleDeg: 2, side: 'back' } })).toEqual({
        width: 6,
        depth: 6,
      });
    });

    it('is never cut, however far it overruns the bed', () => {
      const nine = { ...six, width: gridUnits(9), slant: { angleDeg: 30, side: 'back' as const } };
      const capacity = capacityOf(nine);
      expect(capacity).toMatchObject({ width: 9, depth: 6, slanted: true });
      expect(capacity.pieces).toBeUndefined();
    });

    it('follows the slant of its design', () => {
      upsertRegistryEntry({
        id: DESIGN,
        name: 'Leaned',
        width: 6,
        depth: 6,
        height: 6,
        updatedAt: '2026-12-08T00:00:00.000Z',
        slant: { config: { angleDeg: 30, side: 'back' } },
      });
      expect(capacityOf({ ...six, linkedDesignId: DESIGN }).slanted).toBe(true);
    });

    it('stays upright, and is cut, when its own overhang wins over the slant', () => {
      const overhang = { left: 9, right: 9, front: 9, back: 9, enabled: true };
      const capacity = capacityOf({ ...six, overhang, slant: { angleDeg: 30, side: 'back' } });
      expect(capacity.slanted).toBeUndefined();
      expect(capacity.pieces).toEqual({ widths: [3, 3], depths: [3, 3] });
    });
  });

  describe('the app split mode', () => {
    const nine = { ...long, width: gridUnits(9) };

    it('cuts a bin with no design along grid lines when the app does', () => {
      useSettingsStore.getState().updateSetting('splitMode', 'gridLines');
      expect(capacityOf(nine).pieces).toEqual({ widths: [5, 4], depths: [1] });
    });

    it('cuts a linked design that follows the app along grid lines, and one that chose equal pieces evenly', () => {
      useSettingsStore.getState().updateSetting('splitMode', 'gridLines');
      const FACTS = {
        halfSockets: false,
        latticeX: 'grid',
        latticeY: 'grid',
        solid: false,
      } as const;
      const entry = {
        name: 'Nine',
        width: 9,
        depth: 1,
        height: 3,
        updatedAt: '2026-12-06T00:00:00.000Z',
      };
      upsertRegistryEntry({ id: DESIGN, ...entry, splitGrid: FACTS });
      upsertRegistryEntry({ id: designId('even'), ...entry, splitGrid: FACTS, splitMode: 'equal' });
      resetCustomBinsCache();

      expect(capacityOf({ ...nine, linkedDesignId: DESIGN }).pieces).toEqual({
        widths: [5, 4],
        depths: [1],
      });
      expect(capacityOf({ ...nine, linkedDesignId: designId('even') }).pieces).toEqual({
        widths: [4.5, 4.5],
        depths: [1],
      });
    });
  });
});
