import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { usePassed } from './usePassed';

const NOW = Date.parse('2026-12-08T19:30:00Z');

describe('usePassed', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
  });
  afterEach(() => vi.useRealTimers());

  it('is false without a time, and true for one that is over', () => {
    expect(renderHook(() => usePassed(null)).result.current).toBe(false);
    expect(renderHook(() => usePassed(NOW)).result.current).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('turns true at the time, with no other render, and starts again for a later one', () => {
    const { result, rerender } = renderHook(({ at }) => usePassed(at), {
      initialProps: { at: NOW + 60_000 },
    });
    act(() => vi.advanceTimersByTime(59_000));
    expect(result.current).toBe(false);
    act(() => vi.advanceTimersByTime(3_000));
    expect(result.current).toBe(true);
    rerender({ at: NOW + 120_000 });
    expect(result.current).toBe(false);
    act(() => vi.advanceTimersByTime(60_000));
    expect(result.current).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });
});
