import { beforeEach, describe, expect, it } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useInteractionStore, useLayoutStore } from '@/core/store';
import { gridUnits } from '@/core/types';
import { resetAllStores } from '@/test/testUtils';
import { useShownDrawer } from './useShownDrawer';

describe('useShownDrawer', () => {
  beforeEach(() => {
    resetAllStores();
  });

  it("gives the dragged size during a drag and the layout's drawer after it", () => {
    const { drawer } = useLayoutStore.getState().layout;
    const { result } = renderHook(() => useShownDrawer());
    expect(result.current).toBe(drawer);

    const size = { width: gridUnits(3), depth: gridUnits(2) };
    act(() => useInteractionStore.getState().setDrawerSizePreview(size));
    expect(result.current).toEqual({ ...drawer, ...size });
    expect(useLayoutStore.getState().layout.drawer).toBe(drawer);

    act(() => useInteractionStore.getState().setDrawerSizePreview(null));
    expect(result.current).toBe(drawer);
  });
});
