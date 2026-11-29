// Kept apart from the codec: the app shell reads the fragment at startup, and
// the codec's schema and deflate load only when a link opens.
export const CHANGES_HASH_PREFIX = '#changes=';

function readFragment(): string | null {
  if (typeof window === 'undefined') return null;
  const { hash } = window.location;
  return hash.startsWith(CHANGES_HASH_PREFIX) ? hash.slice(CHANGES_HASH_PREFIX.length) : null;
}

// Read when the app loads: its layout routing rewrites the address to
// /l/{id}/{slug} soon after, and that drops the fragment. The set stays here
// after the address drops it, so a remount of the dialog shows it again.
let pending = readFragment();

/** The address bar still holds a `#changes=` link that Ask AI has not opened. */
export function changeLinkInAddressBar(): boolean {
  return readFragment() !== null;
}

/** The encoded set from the page's `#changes=` link, until the reader applies or closes it. */
export function changeLinkFromURL(): string | null {
  return pending ?? readFragment();
}

function dropFragment(): void {
  if (typeof window === 'undefined' || !window.location.hash.startsWith(CHANGES_HASH_PREFIX)) {
    return;
  }
  window.history.replaceState(null, '', window.location.pathname + window.location.search);
}

/** Drops the fragment, so a reload does not offer the same changes again. The set stays pending. */
export function clearChangeLinkFromURL(): void {
  pending = changeLinkFromURL();
  dropFragment();
}

/** The reader applied or closed the changes: nothing is pending any more. */
export function settleChangeLink(): void {
  pending = null;
  dropFragment();
}
