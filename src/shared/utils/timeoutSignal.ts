/**
 * A signal that aborts after `ms`. `AbortSignal.timeout` came in Safari 16,
 * Chrome 103 and Firefox 100, after the browsers this build targets, so an
 * older one aborts from a controller and a timer. Those browsers drop the
 * abort reason, so a caller must not tell a timeout from other aborts by it.
 */
export function timeoutSignal(ms: number): AbortSignal {
  if ('timeout' in AbortSignal) return AbortSignal.timeout(ms);
  const controller = new AbortController();
  setTimeout(
    () => controller.abort(new DOMException('The operation timed out.', 'TimeoutError')),
    ms
  );
  return controller.signal;
}
