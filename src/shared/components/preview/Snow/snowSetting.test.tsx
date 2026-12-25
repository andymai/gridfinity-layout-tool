import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useSnow } from './snowSetting';

const reduced = vi.hoisted(() => ({ motion: false }));
vi.mock('@/shared/hooks/usePrefersReducedMotion', () => ({
  usePrefersReducedMotion: () => reduced.motion,
}));

const KEY = 'gridfinity-preview-snow';

describe('useSnow', () => {
  beforeEach(() => {
    localStorage.clear();
    reduced.motion = false;
    vi.useFakeTimers({ now: new Date(2026, 11, 25) });
  });
  afterEach(() => vi.useRealTimers());

  it('is on in season, and offers nothing out of season', () => {
    expect(renderHook(useSnow).result.current?.on).toBe(true);
    vi.setSystemTime(new Date(2026, 6, 1));
    expect(renderHook(useSnow).result.current).toBeNull();
  });

  it('starts off for a user who prefers less motion, who can still turn it on', () => {
    reduced.motion = true;
    const { result } = renderHook(useSnow);
    expect(result.current?.on).toBe(false);
    act(() => result.current?.toggle());
    expect(result.current?.on).toBe(true);
  });

  it('remembers the choice, in every preview', () => {
    const first = renderHook(useSnow);
    const second = renderHook(useSnow);
    act(() => first.result.current?.toggle());
    expect(second.result.current?.on).toBe(false);
    expect(localStorage.getItem(KEY)).toBe('off');
    first.unmount();
    second.unmount();
    expect(renderHook(useSnow).result.current?.on).toBe(false);
  });

  it('remembers a choice that storage does not take, until the page goes', () => {
    const full = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    const first = renderHook(useSnow);
    act(() => first.result.current?.toggle());
    first.unmount();
    expect(renderHook(useSnow).result.current?.on).toBe(false);
    full.mockRestore();
    const last = renderHook(useSnow);
    act(() => last.result.current?.toggle());
    expect(localStorage.getItem(KEY)).toBe('on');
  });

  it('follows a change in another tab', () => {
    const { result } = renderHook(useSnow);
    localStorage.setItem(KEY, 'off');
    act(() => void window.dispatchEvent(new StorageEvent('storage', { key: KEY })));
    expect(result.current?.on).toBe(false);
  });

  it('ends with the season while the page is open', () => {
    vi.setSystemTime(new Date(2027, 0, 15, 23, 59));
    const { result } = renderHook(useSnow);
    expect(result.current).not.toBeNull();
    act(() => void vi.advanceTimersByTime(61_000));
    expect(result.current).toBeNull();
  });
});
