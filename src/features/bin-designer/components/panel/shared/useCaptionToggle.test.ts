import { describe, it, expect, beforeEach, vi } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useCaptionToggle } from './useCaptionToggle';
import { useDesignerStore } from '@/features/bin-designer/store';

describe('useCaptionToggle', () => {
  beforeEach(() => {
    useDesignerStore.setState({ currentDesignId: 'a' });
  });

  it('opens on its own while the caption has text', () => {
    const { result } = renderHook(() => useCaptionToggle(true, vi.fn()));
    expect(result.current.isOpen).toBe(true);
  });

  it('opens an empty caption, and clears the text when it closes', () => {
    const clear = vi.fn();
    const { result } = renderHook(() => useCaptionToggle(false, clear));
    act(() => result.current.toggle());
    expect(result.current.isOpen).toBe(true);
    expect(clear).not.toHaveBeenCalled();
    act(() => result.current.toggle());
    expect(result.current.isOpen).toBe(false);
    expect(clear).toHaveBeenCalledTimes(1);
  });

  it('closes an empty caption when another design opens', () => {
    const { result } = renderHook(() => useCaptionToggle(false, vi.fn()));
    act(() => result.current.toggle());
    act(() => useDesignerStore.setState({ currentDesignId: 'b' }));
    expect(result.current.isOpen).toBe(false);
  });
});
