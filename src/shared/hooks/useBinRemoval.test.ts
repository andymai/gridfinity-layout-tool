import { beforeEach, describe, expect, it } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useLayoutStore, useToastStore } from '@/core/store';
import { binId } from '@/core/types';
import { createTestBin, createTestLayout, resetAllStores } from '@/test/testUtils';
import { useBinRemoval } from './useBinRemoval';

describe('useBinRemoval', () => {
  beforeEach(() => {
    resetAllStores();
    useLayoutStore.setState({
      layout: createTestLayout({ bins: ['a', 'b'].map((id) => createTestBin({ id: binId(id) })) }),
    });
  });

  it('deletes from the layout and shows the message in the toasts of the app', () => {
    const { result } = renderHook(() => useBinRemoval());

    act(() => result.current([binId('a')], 'bulk'));

    expect(useLayoutStore.getState().layout.bins.map((bin) => bin.id)).toEqual(['b']);
    expect(useToastStore.getState().toasts.map((toast) => toast.message)).toEqual([
      'Deleted 1 bin',
    ]);
  });

  it('returns the same function after a delete, so memoized callers stay valid', () => {
    const { result } = renderHook(() => useBinRemoval());
    const before = result.current;

    act(() => result.current([binId('a')], 'key'));

    expect(result.current).toBe(before);
  });
});
