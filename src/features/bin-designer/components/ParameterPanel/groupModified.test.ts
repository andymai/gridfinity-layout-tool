import { describe, it, expect } from 'vitest';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants';
import type { BinParams } from '@/features/bin-designer/types';
import { modifiedGroups, type PanelGroup } from './groupModified';

/** Override one param with a value guaranteed to differ structurally from its default. */
const modify = (key: string, value: unknown): BinParams => ({
  ...DEFAULT_BIN_PARAMS,
  [key]: value,
});

const GROUPS: readonly PanelGroup[] = ['shape', 'top', 'interior', 'base', 'text', 'appearance'];
const NONE: Record<PanelGroup, boolean> = {
  shape: false,
  top: false,
  interior: false,
  base: false,
  text: false,
  appearance: false,
};

describe('modifiedGroups', () => {
  it('marks nothing on stock defaults', () => {
    expect(modifiedGroups(DEFAULT_BIN_PARAMS)).toEqual(NONE);
  });

  const cases: ReadonlyArray<[string, unknown, PanelGroup]> = [
    // Shape owns size, walls, custom footprint, drawer fit, and split by fallback.
    ['width', 99, 'shape'],
    ['wallThickness', 9, 'shape'],
    ['walls', { modified: true }, 'shape'],
    ['splitConnectors', { modified: true }, 'shape'],
    ['splitToFitBed', false, 'shape'],
    ['cellMask', { modified: true }, 'shape'],
    ['overhang', { modified: true }, 'shape'],
    ['extraWallHeightMm', 5, 'shape'],
    ['lid', { modified: true }, 'top'],
    ['handles', { modified: true }, 'shape'],
    ['pullTab', { modified: true }, 'shape'],
    ['style', 'solid', 'interior'],
    ['compartments', { modified: true }, 'interior'],
    ['scoop', { modified: true }, 'interior'],
    ['knifeRest', { modified: true }, 'interior'],
    ['slide', { modified: true }, 'interior'],
    ['base', { modified: true }, 'base'],
    ['featureColors', { modified: true }, 'appearance'],
    ['wallPattern', { modified: true }, 'appearance'],
    ['floorPattern', { modified: true }, 'base'],
    ['wallLabelSlots', { modified: true }, 'interior'],
    ['heightUnitMm', 9, 'shape'],
    ['gridUnitMm', 43, 'shape'],
    ['gridUnitMmY', 40, 'shape'],
    ['surfaceText', { modified: true }, 'text'],
    ['textDefaults', { modified: true }, 'text'],
  ];

  it.each(cases)('routes %s to the %s group only', (key, value, group) => {
    const result = modifiedGroups(modify(key, value));
    expect(result[group]).toBe(true);
    for (const other of GROUPS) {
      if (other !== group) expect(result[other]).toBe(false);
    }
  });

  const withBase = (field: string, value: unknown): BinParams => ({
    ...DEFAULT_BIN_PARAMS,
    base: { ...DEFAULT_BIN_PARAMS.base, [field]: value },
  });

  it.each([
    ['stackingLip', false],
    ['lipTip', 'round'],
    ['lipNotches', true],
    ['rimFillet', true],
    ['rimFilletRadius', 0.8],
  ])('lights top for a top rim change (%s)', (field, value) => {
    expect(modifiedGroups(withBase(field, value))).toEqual({ ...NONE, top: true });
  });

  it('lights top for a top rim change', () => {
    expect(modifiedGroups(withBase('stackingLip', false))).toEqual({ ...NONE, top: true });
  });

  it('lights base, not top, for any other base field', () => {
    expect(modifiedGroups(withBase('style', 'magnet'))).toEqual({ ...NONE, base: true });
  });

  it('lights both when the rim and the base change', () => {
    const params: BinParams = {
      ...DEFAULT_BIN_PARAMS,
      base: { ...DEFAULT_BIN_PARAMS.base, stackingLip: false, style: 'magnet' },
    };
    expect(modifiedGroups(params)).toEqual({ ...NONE, top: true, base: true });
  });

  it('lights interior for label slots and base for drainage holes', () => {
    const params: BinParams = {
      ...DEFAULT_BIN_PARAMS,
      wallLabelSlots: {
        enabled: true,
        sides: { front: true, back: false, left: false, right: false },
        everyCells: 1,
      },
      floorPattern: { modified: true } as unknown as BinParams['floorPattern'],
    };
    expect(modifiedGroups(params)).toEqual({ ...NONE, interior: true, base: true });
  });

  it('lights text for a floor text change', () => {
    const params: BinParams = { ...DEFAULT_BIN_PARAMS, surfaceText: { floorText: 'M4 x 10' } };
    expect(modifiedGroups(params)).toEqual({ ...NONE, text: true });
  });
});
