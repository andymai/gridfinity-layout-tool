/** Why a tab that the app opened for a payment or a sign-in came back to the app. */
export type ReturnKind = 'paid' | 'cancelled' | 'signedIn';

const CHANNEL = 'gflt-supporter';
const SIGN_IN_TAB_KEY = 'gridfinity:sign-in-tab';
const SIGN_IN_MAX_MS = 15 * 60 * 1000;

function mark(): void {
  try {
    sessionStorage.setItem(SIGN_IN_TAB_KEY, String(Date.now()));
  } catch {
    // Without storage the tab opens the whole app, which works too.
  }
}

function unmark(): void {
  try {
    sessionStorage.removeItem(SIGN_IN_TAB_KEY);
  } catch {
    // Nothing was stored then.
  }
}

/**
 * Runs `open`, and marks the tab that it opens as one for a sign-in. A new tab
 * starts with a copy of the storage of its opener, and keeps it on the way
 * through the pages of the provider.
 */
export function markingSignInTab<T>(open: () => T): T {
  mark();
  try {
    return open();
  } finally {
    unmark();
  }
}

/** The same for a link. Firefox and Safari copy the storage for it some time after the click ends. */
export function markSignInLink(): void {
  mark();
  setTimeout(unmark, 1_000);
}

function takeSignInMark(): boolean {
  try {
    const at = sessionStorage.getItem(SIGN_IN_TAB_KEY);
    if (at === null) return false;
    sessionStorage.removeItem(SIGN_IN_TAB_KEY);
    return Date.now() - Number(at) <= SIGN_IN_MAX_MS;
  } catch {
    return false;
  }
}

/** The pages that Stripe comes back to. A path such as `//host/` as a link would lead to another site. */
const TOOL_PATH = /^\/(?:(?:designer|baseplate)\/?)?$/;

const thisPage = (): URL => new URL(window.location.href);

/** Null: a usual visit. Reads the mark of a sign-in one time. */
export function returnKind(here = thisPage()): ReturnKind | null {
  if (!TOOL_PATH.test(here.pathname)) return null;
  const supporter = here.searchParams.get('supporter');
  if (supporter === 'paid' || supporter === 'cancelled') return supporter;
  return here.pathname === '/' && takeSignInMark() ? 'signedIn' : null;
}

/** The address of the whole app from a tab that came back, always on this site. */
export function appAddress(here = thisPage()): string {
  if (!TOOL_PATH.test(here.pathname)) return '/';
  const params = new URLSearchParams(here.search);
  params.delete('supporter');
  params.delete('waits');
  const query = params.toString();
  return here.pathname + (query === '' ? '' : `?${query}`);
}

const isReturnKind = (value: unknown): value is ReturnKind =>
  value === 'paid' || value === 'cancelled' || value === 'signedIn';

/** Tells the tab where the maker works. That tab also asks the server, so a lost message costs only time. */
export function announceReturn(kind: ReturnKind): void {
  if (typeof BroadcastChannel === 'undefined') return;
  const channel = new BroadcastChannel(CHANNEL);
  channel.postMessage(kind);
  channel.close();
}

export function onReturn(heard: (kind: ReturnKind) => void): () => void {
  if (typeof BroadcastChannel === 'undefined') return () => {};
  const channel = new BroadcastChannel(CHANNEL);
  channel.addEventListener('message', ({ data }: MessageEvent<unknown>) => {
    if (isReturnKind(data)) heard(data);
  });
  return () => channel.close();
}
