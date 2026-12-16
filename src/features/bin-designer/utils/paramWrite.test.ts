import { beforeEach, describe, expect, it } from 'vitest';
import { useDesignerStore } from '@/features/bin-designer/store';
import { resetAllStores } from '@/test/testUtils';
import { regridCompartments } from '@/shared/utils/compartmentRemap';
import { paramsAfterSet, paramsWithStyle, withStoreSyncs } from './paramWrite';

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
