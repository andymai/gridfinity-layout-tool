import { beforeEach, describe, expect, it } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import {
  storePickedPrinter,
  useHasPickedPrinter,
  usePickedPrinter,
} from '@/shared/components/PrinterPresetSelect/usePickedPrinter';

describe('usePickedPrinter', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('follows a pick in this tab and a change from another tab', () => {
    const picked = renderHook(() => usePickedPrinter());
    const has = renderHook(() => useHasPickedPrinter());
    expect(picked.result.current).toBeNull();
    expect(has.result.current).toBe(false);

    act(() => void storePickedPrinter('prusa-mk4s'));
    expect(picked.result.current).toBe('prusa-mk4s');
    expect(has.result.current).toBe(true);

    act(() => {
      localStorage.clear();
      window.dispatchEvent(new StorageEvent('storage', { key: null }));
    });
    expect(picked.result.current).toBeNull();
    expect(has.result.current).toBe(false);
  });
});
