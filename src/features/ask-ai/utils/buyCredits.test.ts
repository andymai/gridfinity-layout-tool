import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { saveBeforeReload } from '@/shared/pwa/saveBeforeReload';
import { takeCreditsReturn } from '../store/creditsReturn';
import { openPayment, signInToBuy } from './buyCredits';

const PAGE = 'https://checkout.stripe.com/c/pay/1';
const wanted = { had: 1, deep: true };
const fetchMock = vi.fn<typeof fetch>();
const assign = vi.fn();
let address = new URL('https://app.test/');

beforeEach(() => {
  sessionStorage.clear();
  fetchMock.mockReset().mockImplementation(() => Promise.resolve(Response.json({ url: PAGE })));
  assign.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  vi.stubGlobal('window', {
    sessionStorage,
    history: { state: null, replaceState: vi.fn() },
    addEventListener: vi.fn(),
    get location() {
      const { href, pathname, search, hash } = address;
      return { href, pathname, search, hash, assign };
    },
  });
});
afterEach(() => vi.unstubAllGlobals());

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
    expect(await openPayment('designer', wanted)).toBe(true);
    forget();
    expect(sent()).toEqual({ tool: 'designer', design: 'd-1' });
    expect(assign).toHaveBeenCalledExactlyOnceWith(PAGE);
  });

  it('names no design outside the designer, and none that the server would refuse', async () => {
    address = new URL('https://app.test/?id=d-1');
    await openPayment('layout', wanted);
    expect(sent()).toEqual({ tool: 'layout' });
    fetchMock.mockClear();
    address = new URL('https://app.test/designer?id=a.b');
    await openPayment('designer', wanted);
    expect(sent()).toEqual({ tool: 'designer' });
  });

  it.each([
    ['a refusal', () => Promise.resolve(Response.json({ code: 'X' }, { status: 503 }))],
    ['an answer with no address', () => Promise.resolve(Response.json({}))],
    ['no network', () => Promise.reject(new TypeError('offline'))],
  ])('stays here after %s, with no mark', async (_name, answer) => {
    fetchMock.mockImplementation(answer);
    expect(await openPayment('layout', wanted)).toBe(false);
    expect(assign).not.toHaveBeenCalled();
    expect(sessionStorage).toHaveLength(0);
  });
});

it('goes to the sign-in page, and marks the way back to the tool', async () => {
  address = new URL('https://app.test/designer?id=d-1');
  await signInToBuy('google', wanted);
  expect(assign).toHaveBeenCalledExactlyOnceWith('/api/auth/login/google');
  expect(sessionStorage.getItem('gridfinity-community-return-path-v1')).toContain(
    '/designer?id=d-1'
  );
  expect(takeCreditsReturn()).toEqual({ from: 'signIn', ...wanted });
});
