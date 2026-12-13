import { beforeEach, describe, expect, it } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useLayoutStore } from '@/core/store/layout';
import { resetAllStores } from '@/test/testUtils';
import { useBaseplatePageStore } from '@/features/baseplate/store/baseplatePageStore';
import { useShownLowProfileBase } from '@/features/baseplate/hooks/useShownLowProfileBase';

beforeEach(() => {
  resetAllStores();
  useBaseplatePageStore.getState().clearPreview();
});

describe('useShownLowProfileBase', () => {
  it('shows a previewed value over the live one, and the live one after the preview ends', () => {
    const { result } = renderHook(() => useShownLowProfileBase());
    expect(result.current).toBeUndefined();

    act(() => useBaseplatePageStore.getState().setPreview(null, null, true));
    expect(result.current).toBe(true);
    expect(useLayoutStore.getState().layout.lowProfileBase).toBeUndefined();

    act(() => useBaseplatePageStore.getState().clearPreview());
    expect(result.current).toBeUndefined();
  });

  it('shows a previewed full-height base on a low-profile layout', () => {
    useLayoutStore.setState((s) => ({ layout: { ...s.layout, lowProfileBase: true } }));
    const { result } = renderHook(() => useShownLowProfileBase());
    act(() => useBaseplatePageStore.getState().setPreview(null, null, false));
    expect(result.current).toBe(false);
  });
});
