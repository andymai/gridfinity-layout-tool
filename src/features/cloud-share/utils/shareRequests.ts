import type { LayoutId } from '@/core/types';

const last = new Map<LayoutId, Promise<unknown>>();

/**
 * Runs the share requests of one layout in turn. A closed panel leaves its
 * request running, and an answer that comes after the next request's would
 * save an old share over a new one, and lose the only token that deletes it.
 */
export function queueShareRequest<T>(layoutId: LayoutId, run: () => Promise<T>): Promise<T> {
  const request = (last.get(layoutId) ?? Promise.resolve()).then(run, run);
  last.set(layoutId, request);
  const forget = (): void => {
    if (last.get(layoutId) === request) last.delete(layoutId);
  };
  request.then(forget, forget);
  return request;
}
