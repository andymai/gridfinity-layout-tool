import { describe, it, expect } from 'vitest';
import {
  hasCompartmentData,
  regridCompartments,
  remapSlots,
  renumberCompartments,
  withoutCompartmentData,
  withSlot,
} from './compartmentRemap';
import type { CompartmentConfig } from '@/shared/types/bin';

const SETTINGS: CompartmentConfig = {
  cols: 3,
  rows: 1,
  thickness: 1.2,
  cells: [0, 1, 2],
  stash: [{ w: 1, h: 1 }],
  dividerHeight: 12,
  mergeBackground: true,
};

const DATA: Partial<CompartmentConfig> = {
  compartmentTexts: ['a', 'b', 'c'],
  labelPlateWidths: [1, 2, 3],
  labelIcons: ['bolt', 'nut', 'washer'],
  compartmentColors: ['#111111', '#222222', '#333333'],
  compartmentColorScopes: ['floor', 'floorAndWalls', 'floor'],
  floorRaises: [4, 5, 6],
  labelTabsOff: [true, null, true],
  dividerOverrides: [{ compartmentA: 0, compartmentB: 1, offsetStart: 2, offsetEnd: 2 }],
  drawnUnitCells: [0, 1],
  backgroundIds: [2],
};

describe('withoutCompartmentData', () => {
  it('keeps the settings and drops every field that names a compartment', () => {
    const full = { ...SETTINGS, ...DATA };
    expect(withoutCompartmentData(full)).toStrictEqual(SETTINGS);
    expect(hasCompartmentData(full)).toBe(true);
    expect(hasCompartmentData(SETTINGS)).toBe(false);
  });
});

describe('withSlot', () => {
  it('fills the gap before a new entry with null, and leaves the input alone', () => {
    const slots = [1];
    expect(withSlot(slots, 2, 3)).toEqual([1, null, 3]);
    expect(withSlot(undefined, 0, 3)).toEqual([3]);
    expect(slots).toEqual([1]);
  });

  it('drops the nulls at the end, and the list when none is left', () => {
    expect(withSlot([1, null, 3], 2, null)).toEqual([1]);
    expect(withSlot([1], 0, null)).toBeUndefined();
  });
});

describe('remapSlots', () => {
  const isText = (value: unknown): value is string => typeof value === 'string';
  const isPositive = (value: unknown): value is number => typeof value === 'number' && value > 0;

  it('follows each entry to the new id of its compartment, with null for a new one', () => {
    const remap = new Map([
      [0, 0],
      [1, 1],
      [4, 2],
      [2, 3],
    ]);
    expect(remapSlots(['bolt', null, 'nut', 'washer'], remap, isText)).toEqual([
      'bolt',
      null,
      null,
      'nut',
    ]);
  });

  it('drops the entry of a compartment that is gone', () => {
    const remap = new Map([
      [0, 0],
      [3, 1],
    ]);
    expect(remapSlots([1, 2, 3, 2], remap, isPositive)).toEqual([1, 2]);
  });

  it('gives undefined when no entry is left', () => {
    expect(remapSlots([null, null, 2], new Map([[0, 0]]), isPositive)).toBeUndefined();
    expect(remapSlots([0], new Map([[0, 0]]), isPositive)).toBeUndefined();
    expect(remapSlots(undefined, new Map([[0, 0]]), isPositive)).toBeUndefined();
  });
});

describe('regridCompartments', () => {
  it('keeps the labels that fit by position, and nothing else of the old compartments', () => {
    const { compartments, droppedCount } = regridCompartments({ ...SETTINGS, ...DATA }, 1, 2);
    expect(compartments).toStrictEqual({
      ...SETTINGS,
      cols: 1,
      rows: 2,
      cells: [0, 1],
      compartmentTexts: ['a', ''],
    });
    expect(droppedCount).toBe(2);
  });

  it('keeps both labels when an L wraps round the corner of its neighbour', () => {
    const wrapped: CompartmentConfig = {
      ...SETTINGS,
      cols: 2,
      rows: 2,
      cells: [0, 1, 1, 1],
      compartmentTexts: ['front', 'L'],
    };
    const { compartments, droppedCount } = regridCompartments(wrapped, 2, 2);
    expect(compartments.compartmentTexts).toEqual(['front', 'L', '', '']);
    expect(droppedCount).toBe(0);
  });
});

describe('renumberCompartments', () => {
  const base = {
    cols: 2,
    rows: 2,
    thickness: 1.2,
    cells: [3, 3, 7, 7],
    compartmentTexts: ['', '', '', 'top', '', '', '', 'bottom'],
    backgroundIds: [7],
  } as unknown as Parameters<typeof renumberCompartments>[0];

  it('normalises ids and carries every id-keyed array through the same remap', () => {
    const { config, remap } = renumberCompartments(base, [...base.cells], base.backgroundIds);
    expect(config.cells).toEqual([0, 0, 1, 1]);
    expect(config.compartmentTexts).toEqual(['top', 'bottom']);
    expect(config.backgroundIds).toEqual([1]);
    expect(remap.get(3)).toBe(0);
    expect(remap.get(7)).toBe(1);
  });

  it('remaps a caller-supplied background set instead of the config own', () => {
    const { config } = renumberCompartments(base, [...base.cells], [3]);
    expect(config.backgroundIds).toEqual([0]);
  });

  it('drops the markers when there is no leftover', () => {
    const { config } = renumberCompartments(base, [...base.cells], []);
    expect(config).not.toHaveProperty('backgroundIds');
  });

  it('carries every field when the first compartment goes away', () => {
    const dividerOverrides = [
      { compartmentA: 0, compartmentB: 1, offsetStart: 2, offsetEnd: 2 },
      { compartmentA: 1, compartmentB: 2, offsetStart: 3, offsetEnd: 3 },
    ];
    const { config } = renumberCompartments({ ...SETTINGS, ...DATA, dividerOverrides }, [1, 1, 2]);
    expect(config).toStrictEqual({
      ...SETTINGS,
      cells: [0, 0, 1],
      compartmentTexts: ['b', 'c'],
      labelPlateWidths: [2, 3],
      labelIcons: ['nut', 'washer'],
      compartmentColors: ['#222222', '#333333'],
      compartmentColorScopes: ['floorAndWalls', 'floor'],
      floorRaises: [5, 6],
      labelTabsOff: [null, true],
      dividerOverrides: [{ compartmentA: 0, compartmentB: 1, offsetStart: 3, offsetEnd: 3 }],
      backgroundIds: [1],
    });
  });

  it('drops the entries that an imported file holds in the wrong type', () => {
    const imported = {
      ...SETTINGS,
      labelPlateWidths: ['36', 24, null],
      labelIcons: [7, 'nut', null],
      compartmentColors: ['', 5, '#333333'],
      compartmentColorScopes: ['ceiling', 'floor', 1],
      floorRaises: ['4', -1, 6],
      labelTabsOff: ['true', false, true],
    } as unknown as CompartmentConfig;
    const { config } = renumberCompartments(imported, [...SETTINGS.cells]);
    expect(config.labelTabsOff).toEqual([null, null, true]);
    expect(config.labelPlateWidths).toEqual([null, 24, null]);
    expect(config.labelIcons).toEqual([null, 'nut', null]);
    expect(config.compartmentColors).toEqual([null, null, '#333333']);
    expect(config.compartmentColorScopes).toEqual([null, 'floor', null]);
    expect(config.floorRaises).toEqual([null, null, 6]);
  });

  it('drops the tilt between two compartments that no longer touch', () => {
    const tilted: CompartmentConfig = {
      ...SETTINGS,
      cells: [0, 0, 1],
      dividerOverrides: [{ compartmentA: 0, compartmentB: 1, offsetStart: 2, offsetEnd: 2 }],
    };
    expect(renumberCompartments(tilted, [0, 2, 1]).config.dividerOverrides).toBeUndefined();
  });
});
