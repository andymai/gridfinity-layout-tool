import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useRaisedThickness } from './useRaisedThickness';

const show = () =>
  renderHook(({ id, mm }: { id: string; mm: number }) => useRaisedThickness(id, mm, 2), {
    initialProps: { id: 'a', mm: 2 },
  });

describe('useRaisedThickness', () => {
  it('keeps the old thickness until the part changes, and does not bring it back', () => {
    const { result, rerender } = show();
    act(() => result.current.note(1.2));
    expect(result.current.fromMm).toBe(1.2);
    rerender({ id: 'a', mm: 2.4 });
    expect(result.current.fromMm).toBeNull();
    rerender({ id: 'a', mm: 2 });
    expect(result.current.fromMm).toBeNull();
  });

  it('drops it on another design, and when the texture goes', () => {
    const { result, rerender } = show();
    act(() => result.current.note(1.2));
    act(() => result.current.note(null));
    expect(result.current.fromMm).toBeNull();
    act(() => result.current.note(0.8));
    rerender({ id: 'b', mm: 2 });
    expect(result.current.fromMm).toBeNull();
  });
});
