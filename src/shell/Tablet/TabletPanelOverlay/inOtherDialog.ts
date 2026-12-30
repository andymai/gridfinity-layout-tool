/** A key from a dialog or a popover that lies over the overlay, which takes its own keys. */
export function inOtherDialog(target: EventTarget | null, own: Node | null): boolean {
  if (!(target instanceof Element)) return false;
  if (own?.contains(target)) return false;
  return target.closest('[aria-modal="true"], [data-popover]') !== null;
}
