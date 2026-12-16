import { describe, it, expect, beforeEach } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { resetAllStores } from '@/test/testUtils';
import { useLayoutStore } from '@/core/store/layout';
import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import { gridUnits, mm } from '@/core/types';
import { setBaseplatePreview, useBaseplatePageStore } from '../store/baseplatePageStore';
import { storedGenerationInput } from './storedGenerationInput';
import { useShownPlateParams } from './useShownPlateParams';

describe('useShownPlateParams', () => {
  beforeEach(() => {
    resetAllStores();
    useBaseplatePageStore.getState().clearPreview();
  });

  it('follows the plate that the generator builds, through edits and previews', () => {
    const { result } = renderHook(() => useShownPlateParams());
    const live = result.current;
    expect(live).toEqual(storedGenerationInput().params);

    act(() => {
      useLayoutStore.setState((state) => ({
        layout: {
          ...state.layout,
          gridUnitMmY: mm(50),
          drawer: { ...state.layout.drawer, width: gridUnits(7) },
        },
      }));
    });
    expect(result.current).toEqual(storedGenerationInput().params);
    expect(result.current).toMatchObject({ width: 7, gridUnitMmY: 50 });

    act(() => {
      setBaseplatePreview({ ...DEFAULT_BASEPLATE_PARAMS, magnetHoles: true }, null, true);
    });
    expect(result.current).toEqual(storedGenerationInput().params);
    expect(result.current).toMatchObject({ magnetHoles: true, lowProfileBase: true });

    act(() => {
      useBaseplatePageStore.getState().clearPreview();
    });
    expect(result.current).toEqual(storedGenerationInput().params);
    expect(result.current.magnetHoles).toBe(live.magnetHoles);
  });

  it('keeps its result while an unrelated part of the layout changes', () => {
    const { result } = renderHook(() => useShownPlateParams());
    const before = result.current;
    act(() => {
      useLayoutStore.setState((state) => ({ layout: { ...state.layout, name: 'Renamed' } }));
    });
    expect(result.current).toBe(before);
  });
});
