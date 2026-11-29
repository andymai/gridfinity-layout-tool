// Kept apart from the codec: the app shell reads the fragment at startup, and
// the codec's schema and deflate load only when a link opens.
export const CHANGES_HASH_PREFIX = '#changes=';

function readFragment(): string | null {
  if (typeof window === 'undefined') return null;
  const { hash } = window.location;
  return hash.startsWith(CHANGES_HASH_PREFIX) ? hash.slice(CHANGES_HASH_PREFIX.length) : null;
}

// Read when the app loads: its layout routing rewrites the address to
// /l/{id}/{slug} soon after, and that drops the fragment.
let atLoad = readFragment();

/** The encoded set in the page's `#changes=` fragment as the page loaded, or null. */
export function changeLinkFromURL(): string | null {
  return atLoad ?? readFragment();
}

/** Forgets the link and drops the fragment, so a reload does not offer the same changes again. */
export function clearChangeLinkFromURL(): void {
  atLoad = null;
  if (typeof window === 'undefined' || !window.location.hash.startsWith(CHANGES_HASH_PREFIX)) {
    return;
  }
  window.history.replaceState(null, '', window.location.pathname + window.location.search);
}
