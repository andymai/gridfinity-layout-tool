export const ABANDONED_MESSAGE = 'Abandoned: nothing waits for the result';

/**
 * Aborts work whose result nothing wants any more: an effect cleanup, or a run
 * that a newer run replaces. The fixed reason lets the error filter drop a copy
 * of the rejection that code outside the app (a `fetch` wrapper in an extension)
 * leaves unhandled, and keeps the name `AbortError` for every catch that checks it.
 */
export function abandon(controller: AbortController | null | undefined): void {
  controller?.abort(new DOMException(ABANDONED_MESSAGE, 'AbortError'));
}
