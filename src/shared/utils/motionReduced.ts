/** The app's own Reduce motion only sets an attribute, and CSS can't stop a move that a script makes. */
export function motionReduced(): boolean {
  return (
    window.matchMedia('(prefers-reduced-motion: reduce)').matches ||
    document.documentElement.dataset.reduceMotion === 'true'
  );
}
