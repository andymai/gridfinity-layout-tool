/**
 * The z-index for something that `anchor` opens in a portal on the body, so it
 * stacks above the modal dialog that holds the anchor. Undefined outside one.
 */
export function layerAboveDialog(anchor: Element | null | undefined): number | undefined {
  const host = anchor?.closest<HTMLElement>('[aria-modal="true"]');
  const layer = host ? Number.parseInt(getComputedStyle(host).zIndex, 10) : Number.NaN;
  return Number.isFinite(layer) ? layer + 1 : undefined;
}
