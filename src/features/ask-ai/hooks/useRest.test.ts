import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import type { Rest } from '@/agent/client/sessionTypes';
import { useAskAiStore } from '../store/askAiStore';
import { useRest } from './useRest';

const NOW = Date.parse('2026-12-08T19:30:00Z');
const BACK = Date.parse('2026-12-09T00:00:00Z');
const all = (backAt: number | null): Rest => ({ own: false, limit: null, backAt });

describe('useRest', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    useAskAiStore.setState({ resting: false, rest: null });
  });
  afterEach(() => vi.useRealTimers());

  it('says nothing while Ask AI takes questions', () => {
    const { result } = renderHook(() => useRest(false, null));
    expect(result.current).toEqual({ resting: false, rest: null });
  });

  it('takes the rest from the status of the page load, and a newer one from the chat', () => {
    useAskAiStore.setState({ resting: true, rest: all(BACK) });
    const own: Rest = { own: true, limit: 15, backAt: BACK };
    const { result, rerender } = renderHook(
      ({ resting, rest }: { resting: boolean; rest: Rest | null }) => useRest(resting, rest),
      { initialProps: { resting: false, rest: null as Rest | null } }
    );
    expect(result.current).toEqual({ resting: true, rest: all(BACK) });
    rerender({ resting: true, rest: own });
    expect(result.current).toEqual({ resting: true, rest: own });
  });

  it('ends at the time that the server gave, with no reload', () => {
    const { result } = renderHook(() => useRest(true, all(BACK)));
    expect(result.current.resting).toBe(true);
    act(() => {
      vi.advanceTimersByTime(BACK - NOW - 1000);
    });
    expect(result.current.resting).toBe(true);
    act(() => {
      vi.advanceTimersByTime(3000);
    });
    expect(result.current).toEqual({ resting: false, rest: null });
    // The rest is over, so nothing waits for it: a timer here would fire and render in a loop.
    expect(vi.getTimerCount()).toBe(0);
  });

  it('stays until a reload when the server gave no time', () => {
    const { result } = renderHook(() => useRest(true, all(null)));
    act(() => {
      vi.advanceTimersByTime(48 * 60 * 60 * 1000);
    });
    expect(result.current.resting).toBe(true);
    // An old chat can hold a flag with no detail.
    expect(renderHook(() => useRest(true, null)).result.current).toEqual({
      resting: true,
      rest: null,
    });
  });
});
