import { describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useTurnEvents } from './useTurnEvents';

describe('useTurnEvents', () => {
  it('tells once that the view was turned by hand', () => {
    const onTurned = vi.fn();
    const { result } = renderHook(() => useTurnEvents(onTurned));
    result.current.onStart();
    result.current.onChange();
    result.current.onChange();
    result.current.onEnd();
    expect(onTurned).toHaveBeenCalledTimes(1);
  });

  it('says nothing of a click, or of a move that the app makes', () => {
    const onTurned = vi.fn();
    const { result } = renderHook(() => useTurnEvents(onTurned));
    result.current.onStart();
    result.current.onEnd();
    result.current.onChange();
    expect(onTurned).not.toHaveBeenCalled();
  });
});
