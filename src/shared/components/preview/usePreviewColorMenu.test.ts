import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { usePreviewColorMenu } from './usePreviewColorMenu';

describe('usePreviewColorMenu', () => {
  it('says once that it opened, whatever is picked in it', () => {
    const onOpened = vi.fn();
    const { result } = renderHook(() => usePreviewColorMenu(onOpened, true));
    expect(onOpened).not.toHaveBeenCalled();
    act(() => result.current.setOpen(true));
    expect(onOpened).toHaveBeenCalledTimes(1);
  });

  it('closes on Escape', () => {
    const { result } = renderHook(() => usePreviewColorMenu(vi.fn(), true));
    act(() => result.current.setOpen(true));
    act(() => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    });
    expect(result.current.open).toBe(false);
  });
});
