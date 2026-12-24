import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { createRegisteredSource } from '@/shared/hooks/createRegisteredSource';

function changingSource(initial: string) {
  let value = initial;
  let notify: () => void = () => undefined;
  const stop = vi.fn();
  return {
    stop,
    set: (next: string): void => {
      value = next;
      notify();
    },
    source: {
      read: () => value,
      subscribe: (onChange: () => void) => {
        notify = onChange;
        return stop;
      },
    },
  };
}

describe('createRegisteredSource', () => {
  it('reads the fallback until a source is registered, and after it is removed', () => {
    const shared = createRegisteredSource('none');
    const { result } = renderHook(() => shared.useValue());
    expect(result.current).toBe('none');
    act(() => shared.register(changingSource('first').source));
    expect(result.current).toBe('first');
    expect(shared.read()).toBe('first');
    act(() => shared.register(null));
    expect(result.current).toBe('none');
  });

  it('follows the changes of its source', () => {
    const shared = createRegisteredSource('none');
    const { source, set } = changingSource('first');
    shared.register(source);
    const { result } = renderHook(() => shared.useValue());
    act(() => set('second'));
    expect(result.current).toBe('second');
  });

  it('passes on a registered null instead of the fallback', () => {
    const shared = createRegisteredSource<string | null>('none');
    shared.register({ read: () => null, subscribe: () => () => undefined });
    expect(shared.read()).toBeNull();
  });

  it('lets go of a source that another replaces', () => {
    const shared = createRegisteredSource('none');
    const old = changingSource('old');
    shared.register(old.source);
    shared.register(changingSource('new').source);
    expect(old.stop).toHaveBeenCalledTimes(1);
    expect(shared.read()).toBe('new');
  });
});
