import { beforeEach, describe, expect, it } from 'vitest';
import { useDesignerStore } from '@/features/bin-designer/store';
import { resetAllStores } from '@/test/testUtils';
import { DEFAULT_BIN_PARAMS, DESIGNER_CONSTRAINTS } from '@/features/bin-designer/constants';
import { migrateParams } from '@/features/bin-designer/constants/paramMigration';
import type { BinParams, Cutout } from '@/features/bin-designer/types';
import { applyOverrides } from '@/shared/utils/applyOverrides';
import { regridCompartments } from '@/shared/utils/compartmentRemap';
import { withStoreSyncs } from '@/shared/utils/derivedParams';
import { paramsAfterSet, paramsWithStyle } from './paramWrite';

beforeEach(() => resetAllStores());

describe('paramsAfterSet', () => {
  it('gives the params that setParams stores, for a resize and for other settings', () => {
    const store = useDesignerStore.getState();
    store.setParams({ width: 2, depth: 2 });
    for (const partial of [{ width: 3 }, { height: 9 }, { wallThickness: 1.6, depth: 1 }]) {
      const before = useDesignerStore.getState().params;
      const expected = withStoreSyncs(paramsAfterSet(before, partial));
      useDesignerStore.getState().setParams(partial);
      expect(useDesignerStore.getState().params).toEqual(expected);
    }
  });

  it('keeps a custom shape on the footprint, and drops it when it covers all of it', () => {
    const params = useDesignerStore.getState().params;
    const mask = { cols: 4, rows: 4, cells: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0] };
    const shaped = { ...params, width: 2, depth: 2, cellMask: mask } as typeof params;
    expect(paramsAfterSet(shaped, { height: 9 }).cellMask).toBe(mask);
    expect(paramsAfterSet(shaped, { width: 3 }).cellMask).not.toBe(mask);
  });

  it('regrids the compartments as the grid buttons do', () => {
    const store = useDesignerStore.getState();
    store.setParams({ width: 2, depth: 2 });
    store.setCompartmentGrid(2, 2);
    const before = useDesignerStore.getState().params.compartments;
    const expected = regridCompartments(before, 3, 1).compartments;
    useDesignerStore.getState().setCompartmentGrid(3, 1);
    expect(useDesignerStore.getState().params.compartments).toEqual(expected);
  });
});

describe('paramsWithStyle', () => {
  it('keeps base.solid in step with the solid style, both ways', () => {
    const standard = useDesignerStore.getState().params;
    expect(paramsWithStyle(standard, standard.style)).toBe(standard);
    const solid = paramsWithStyle(standard, 'solid');
    expect(solid).toMatchObject({ style: 'solid', base: { solid: true } });
    expect(paramsWithStyle(solid, 'standard')).toMatchObject({
      style: 'standard',
      base: { solid: false },
    });
  });

  it('takes a crafted style as a plain value, with no inherited feature', () => {
    const standard = useDesignerStore.getState().params;
    const crafted = 'constructor' as typeof standard.style;
    expect(paramsWithStyle(standard, crafted)).toMatchObject({ style: 'constructor' });
  });
});

describe('the values that follow from other settings', () => {
  const NONE = { left: 0, right: 0, front: 0, back: 0 };
  const leaning = (deg: number, enabled = true): BinParams['overhang'] => ({
    ...NONE,
    enabled,
    taper: { ...NONE, profile: 'draft', bandHeight: 0, angleDeg: { ...NONE, right: deg } },
  });
  const pocket: Cutout = {
    id: 'pocket',
    shape: 'circle',
    x: 10,
    y: 10,
    width: 12,
    depth: 12,
    cutDepth: 1,
    rotation: 0,
    cornerRadius: 0,
    label: '',
    groupId: null,
    depthMode: 'floor',
    floorMm: 8,
  };
  const unitLid = { ...DEFAULT_BIN_PARAMS.lid, enabled: true, heightUnits: 3 };
  const slant = { angleDeg: 20, side: 'back' as const };

  const designs: [string, Partial<BinParams>, (params: BinParams) => unknown, unknown][] = [
    ['a leaning wall', { overhang: leaning(5) }, (p) => p.overhang?.right, 5.1],
    ['a slanted bin', { slant }, (p) => p.base.stackingLip, false],
    ['a lid in height units', { lid: unitLid }, (p) => p.lid.extraHeightMm > 0, true],
    ['a pocket held to its floor', { cutouts: [pocket] }, (p) => p.cutouts[0].cutDepth, 54.3],
    [
      'a slant, a lid in units and a lean past 45 degrees in a disabled overhang',
      { slant, lid: unitLid, overhang: leaning(60, false) },
      (p) => [p.base.stackingLip, p.overhang?.taper?.angleDeg?.right, p.overhang?.right],
      [false, 45, DESIGNER_CONSTRAINTS.MAX_TAPER],
    ],
  ];

  it.each(designs)(
    'are the same in a variant, a load and the store: %s',
    (_, stored, read, expected) => {
      const parent = migrateParams({ ...DEFAULT_BIN_PARAMS, height: 3, ...stored });

      const variant = applyOverrides(parent, { dimensions: { height: 9 } }).params;
      useDesignerStore.getState().setParams(parent, { loaded: true });
      useDesignerStore.getState().setParams({ height: 9 });

      expect(read(variant)).toEqual(expected);
      expect(migrateParams(variant)).toEqual(variant);
      expect(useDesignerStore.getState().params).toEqual(variant);
    }
  );
});
