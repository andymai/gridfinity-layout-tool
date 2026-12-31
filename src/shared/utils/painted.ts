const HIDDEN_TAB_MS = 200;

/**
 * Resolves once the browser painted the state that was set before the call.
 * One frame or a zero timeout can run before React commits. A hidden tab
 * paints no frame, so a timer ends the wait there.
 */
export function painted(): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, HIDDEN_TAB_MS);
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        clearTimeout(timer);
        resolve();
      })
    );
  });
}
