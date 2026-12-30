import { isAppDataCleared } from '@/core/storage/dataCleared';

// Per tab, because the reader comes back to the tab that they left.
const LEFT_KEY = 'gridfinity:ask-ai-credits-left';
/** Stripe sends the buyer back with this parameter: `bought` or `cancelled`. */
const PARAM = 'credits';

/** What the reader left the page for. */
export interface CreditsLeave {
  readonly to: 'signIn' | 'payment';
  /** The credits that the account had. */
  readonly had: number;
  /** They want the credits for Deep. */
  readonly deep: boolean;
}

export interface CreditsReturn extends Pick<CreditsLeave, 'had' | 'deep'> {
  readonly from: 'signIn' | 'bought' | 'notBought';
}

/** Null: the reader did not leave. */
export function markCreditsLeave(leave: CreditsLeave | null): void {
  if (isAppDataCleared()) return;
  try {
    if (leave === null) window.sessionStorage.removeItem(LEFT_KEY);
    else window.sessionStorage.setItem(LEFT_KEY, JSON.stringify(leave));
  } catch {
    // With a blocked store the reader opens Ask AI again by hand.
  }
}

function takeMark(): CreditsLeave | null {
  try {
    const mark = window.sessionStorage.getItem(LEFT_KEY);
    if (mark === null) return null;
    window.sessionStorage.removeItem(LEFT_KEY);
    const { to, had, deep } = JSON.parse(mark) as Partial<Record<keyof CreditsLeave, unknown>>;
    return {
      to: to === 'signIn' ? 'signIn' : 'payment',
      had: typeof had === 'number' ? had : 0,
      deep: deep === true,
    };
  } catch {
    return null;
  }
}

function takeParam(): string | null {
  const url = new URL(window.location.href);
  const value = url.searchParams.get(PARAM);
  if (value === null) return null;
  url.searchParams.delete(PARAM);
  window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
  return value;
}

/** How the reader came back to this page, one time for each way back. Null: they did not leave for credits. */
export function takeCreditsReturn(): CreditsReturn | null {
  if (typeof window === 'undefined') return null;
  const param = takeParam();
  const mark = takeMark();
  if (mark === null && param === null) return null;
  const { had, deep } = mark ?? { had: 0, deep: false };
  if (param === 'bought') return { from: 'bought', had, deep };
  // The Back button of the browser gives no parameter.
  return { from: param === null && mark?.to === 'signIn' ? 'signIn' : 'notBought', had, deep };
}
