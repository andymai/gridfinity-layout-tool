import { useSyncExternalStore } from 'react';

export interface RegisteredSource<T> {
  /** The same value until `subscribe` reports a change. */
  readonly read: () => T;
  readonly subscribe: (onChange: () => void) => () => void;
}

/**
 * A value that a feature owns and shared code reads. The shell registers the
 * feature's source, so shared code needs no import from it. Until then, and
 * after `register(null)`, every reader gets `fallback`.
 */
export function createRegisteredSource<T>(fallback: T) {
  const listeners = new Set<() => void>();
  let source: RegisteredSource<T> | null = null;
  let stopSource: (() => void) | null = null;

  const notify = (): void => listeners.forEach((listener) => listener());
  const read = (): T => (source ? source.read() : fallback);
  const subscribe = (onChange: () => void): (() => void) => {
    listeners.add(onChange);
    return () => listeners.delete(onChange);
  };

  return {
    read,
    register: (next: RegisteredSource<T> | null): void => {
      stopSource?.();
      source = next;
      stopSource = next ? next.subscribe(notify) : null;
      notify();
    },
    useValue: (): T => useSyncExternalStore(subscribe, read, read),
  };
}
