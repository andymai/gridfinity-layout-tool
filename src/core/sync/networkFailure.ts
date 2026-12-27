const failures = new WeakSet<object>();

/**
 * Remembers what `fetch` rejected with. Only the error itself can tell: an
 * operation on this device rejects with a `TypeError` or an `AbortError` too.
 */
export function noteNetworkFailure(error: unknown): void {
  if (typeof error === 'object' && error !== null) failures.add(error);
}

export function isNetworkFailure(error: unknown): boolean {
  return typeof error === 'object' && error !== null && failures.has(error);
}
