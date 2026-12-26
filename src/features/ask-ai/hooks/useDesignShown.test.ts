import { describe, expect, it } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { registerDesignOnScreen } from '../adapter';
import { useDesignShown } from './useDesignShown';

describe('useDesignShown', () => {
  it('answers again when the designer gives its source after the first render', () => {
    const design = { designId: 'd1', session: 1 };
    const { result } = renderHook(() => useDesignShown(design));
    expect(result.current).toBe(false);

    const listeners = new Set<() => void>();
    let open = 'd1';
    act(() =>
      registerDesignOnScreen({
        subscribe: (listener) => {
          listeners.add(listener);
          return () => listeners.delete(listener);
        },
        shows: (ref) => ref.designId === open,
        inSession: () => false,
      })
    );
    expect(result.current).toBe(true);

    act(() => {
      open = 'd2';
      for (const listener of listeners) listener();
    });
    expect(result.current).toBe(false);
  });

  it('is false for no design', () => {
    const { result } = renderHook(() => useDesignShown(null));
    expect(result.current).toBe(false);
  });
});
