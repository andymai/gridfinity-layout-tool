import { afterEach, describe, it, expect } from 'vitest';
import { renderHook } from '@testing-library/react';
import { _resetAppDataCleared, beginDataClear } from '@/core/storage/dataCleared';
import { holdUnload, useBeforeUnloadGuard } from './useBeforeUnloadGuard';

function unloadIsBlocked(): boolean {
  const event = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
}

describe('useBeforeUnloadGuard', () => {
  afterEach(_resetAppDataCleared);

  it('does not block unload while inactive', () => {
    renderHook(() => useBeforeUnloadGuard(false));
    expect(unloadIsBlocked()).toBe(false);
  });

  it('blocks unload while active', () => {
    renderHook(() => useBeforeUnloadGuard(true));
    expect(unloadIsBlocked()).toBe(true);
  });

  it('follows the active flag as it changes', () => {
    const { rerender } = renderHook(({ active }) => useBeforeUnloadGuard(active), {
      initialProps: { active: false },
    });
    expect(unloadIsBlocked()).toBe(false);

    rerender({ active: true });
    expect(unloadIsBlocked()).toBe(true);

    rerender({ active: false });
    expect(unloadIsBlocked()).toBe(false);
  });

  it('lets a page go whose data was cleared', () => {
    renderHook(() => useBeforeUnloadGuard(true));
    beginDataClear(true);
    expect(unloadIsBlocked()).toBe(false);
  });

  it('blocks unload with no component until it is released, also when data was cleared', () => {
    const release = holdUnload();
    beginDataClear(true);
    expect(unloadIsBlocked()).toBe(true);
    release();
    expect(unloadIsBlocked()).toBe(false);
  });

  it('stops blocking unload after unmount', () => {
    const { unmount } = renderHook(() => useBeforeUnloadGuard(true));
    unmount();
    expect(unloadIsBlocked()).toBe(false);
  });
});
