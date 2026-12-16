import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useGenerationElapsed } from './useGenerationElapsed';

const advance = (ms: number) => act(() => vi.advanceTimersByTime(ms));

describe('useGenerationElapsed', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('says nothing for the first two seconds, then counts whole seconds', () => {
    const { result } = renderHook(() => useGenerationElapsed(true));
    advance(1900);
    expect(result.current).toBeNull();
    advance(1200);
    expect(result.current).toBe(3);
  });

  it('starts again from nothing for the next generation', () => {
    const { result, rerender } = renderHook(({ busy }) => useGenerationElapsed(busy), {
      initialProps: { busy: true },
    });
    advance(5000);
    expect(result.current).toBe(5);
    rerender({ busy: false });
    expect(result.current).toBeNull();
    rerender({ busy: true });
    expect(result.current).toBeNull();
    advance(2500);
    expect(result.current).toBe(2);
  });
});
