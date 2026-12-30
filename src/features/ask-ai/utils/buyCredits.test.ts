import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { saveBeforeReload } from '@/shared/pwa/saveBeforeReload';
import { FORCED_SIGN_OUT_EVENT } from '@/core/sync/apiFetch';
import { useSessionStore } from '@/core/sync/session/useSession';
import { takeCreditsReturn } from '../store/creditsReturn';
import { openPayment, signInToBuy } from './buyCredits';

const PAGE = 'https://checkout.stripe.com/c/pay/1';
const wanted = { had: 1, deep: true };
const fetchMock = vi.fn<typeof fetch>();
const assign = vi.fn();
let address = new URL('https://app.test/');
let page = new EventTarget();

/** The end of a departure, without its waits. */
async function endOf<T>(left: Promise<T>): Promise<T> {
  await vi.runAllTimersAsync();
  return left;
}
/** The browser asks about edits that are not stored, and the reader stays. */
const stay = (): void => {
  page.addEventListener('beforeunload', (event) => event.preventDefault(), { once: true });
  assign.mockImplementationOnce(() =>
    page.dispatchEvent(new Event('beforeunload', { cancelable: true }))
  );
};

beforeEach(() => {
  vi.useFakeTimers();
  page = new EventTarget();
  sessionStorage.clear();
  useSessionStore.setState({ status: 'authenticated' });
  fetchMock.mockReset().mockImplementation(() => Promise.resolve(Response.json({ url: PAGE })));
  assign.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  vi.stubGlobal('window', {
    sessionStorage,
    history: { state: null, replaceState: vi.fn() },
    addEventListener: page.addEventListener.bind(page),
    dispatchEvent: page.dispatchEvent.bind(page),
    get location() {
      const { href, pathname, search, hash } = address;
      return { href, pathname, search, hash, assign };
    },
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const sent = (): unknown => JSON.parse(fetchMock.mock.calls[0]?.[1]?.body as string);

describe('the way to the payment page', () => {
  it('stores the last edits first, because a new design gets its address with them', async () => {
    address = new URL('https://app.test/designer');
    let edited = true;
    const forget = saveBeforeReload(() => {
      if (!edited) return null;
      edited = false;
      address = new URL('https://app.test/designer?id=d-1');
      return Promise.resolve(true);
    });
    expect(await endOf(openPayment('designer', wanted))).toBe('left');
    forget();
    expect(sent()).toEqual({ tool: 'designer', design: 'd-1' });
    expect(assign).toHaveBeenCalledExactlyOnceWith(PAGE);
  });

  it('names no design outside the designer, and none that the server would refuse', async () => {
    address = new URL('https://app.test/?id=d-1');
    await endOf(openPayment('layout', wanted));
    expect(sent()).toEqual({ tool: 'layout' });
    fetchMock.mockClear();
    address = new URL('https://app.test/designer?id=a.b');
    await endOf(openPayment('designer', wanted));
    expect(sent()).toEqual({ tool: 'designer' });
  });

  it.each([
    ['a refusal', () => Promise.resolve(Response.json({ code: 'X' }, { status: 503 }))],
    ['an answer with no address', () => Promise.resolve(Response.json({}))],
    ['no network', () => Promise.reject(new TypeError('offline'))],
  ])('stays here after %s, with no mark', async (_name, answer) => {
    fetchMock.mockImplementation(answer);
    expect(await endOf(openPayment('layout', wanted))).toBe('failed');
    expect(assign).not.toHaveBeenCalled();
    expect(sessionStorage).toHaveLength(0);
  });

  it('asks for a sign-in, and tells of no failure, when the session ended', async () => {
    page.addEventListener(FORCED_SIGN_OUT_EVENT, () =>
      useSessionStore.setState({ status: 'anonymous' })
    );
    fetchMock.mockImplementation(() => Promise.resolve(Response.json({}, { status: 401 })));
    expect(await endOf(openPayment('layout', wanted))).toBe('here');
    expect(assign).not.toHaveBeenCalled();
  });

  it('is over for a reader who stays when the browser asks, with no mark', async () => {
    stay();
    expect(await endOf(openPayment('layout', wanted))).toBe('here');
    expect(takeCreditsReturn()).toBeNull();
  });
});

it('goes to the sign-in page, and marks the way back to the tool', async () => {
  address = new URL('https://app.test/designer?id=d-1');
  expect(await endOf(signInToBuy('google', wanted))).toBe('left');
  expect(assign).toHaveBeenCalledExactlyOnceWith('/api/auth/login/google');
  expect(sessionStorage.getItem('gridfinity-community-return-path-v1')).toContain(
    '/designer?id=d-1'
  );
  expect(takeCreditsReturn()).toEqual({ from: 'signIn', ...wanted });
});

it('forgets the way to the sign-in page for a reader who stays', async () => {
  stay();
  expect(await endOf(signInToBuy('google', wanted))).toBe('here');
  expect(takeCreditsReturn()).toBeNull();
});
