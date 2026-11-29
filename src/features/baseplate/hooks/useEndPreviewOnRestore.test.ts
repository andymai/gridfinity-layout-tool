import { beforeEach, describe, expect, it } from 'vitest';
import { renderHook } from '@testing-library/react';
import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import { useLayoutStore } from '@/core/store/layout';
import { mm } from '@/core/types';
import { resetAllStores } from '@/test/testUtils';
import { useBaseplatePageStore } from '../store/baseplatePageStore';
import { useEndPreviewOnRestore } from './useEndPreviewOnRestore';

const proposed = { ...DEFAULT_BASEPLATE_PARAMS, magnetHoles: true };

beforeEach(() => {
  resetAllStores();
  useBaseplatePageStore.getState().setPreviewParams(null);
});

describe('useEndPreviewOnRestore', () => {
  it('keeps the preview through the Apply that writes it, and ends it on any other change', () => {
    renderHook(() => useEndPreviewOnRestore());
    useBaseplatePageStore.getState().setPreviewParams(proposed);
    useLayoutStore.setState((state) => ({
      layout: { ...state.layout, baseplateParams: { ...proposed } },
    }));
    expect(useBaseplatePageStore.getState().previewParams).toBe(proposed);
    useLayoutStore.setState((state) => ({
      layout: { ...state.layout, baseplateParams: { ...proposed, paddingLeft: mm(2) } },
    }));
    expect(useBaseplatePageStore.getState().previewParams).toBeNull();
  });
});
