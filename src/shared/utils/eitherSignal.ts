/**
 * Aborts when either signal does. Safari 15 has no AbortSignal.any. The
 * listeners stay until one of the signals fires.
 */
export function eitherSignal(first: AbortSignal, second: AbortSignal): AbortSignal {
  const both = new AbortController();
  const abort = (): void => both.abort();
  if (first.aborted || second.aborted) abort();
  first.addEventListener('abort', abort, { once: true });
  second.addEventListener('abort', abort, { once: true });
  return both.signal;
}
