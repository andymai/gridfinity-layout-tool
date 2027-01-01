// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useSessionStore } from '@/core/sync/session/useSession';
import { resetAllStores } from '@/test/testUtils';
import {
  backToChoices,
  chooseProduct,
  forgetCheckout,
  openCheckout,
  payForChoice,
  reloadOffer,
  signInForChoice,
  useCheckout,
} from './checkout';
import { announceReturn } from './returnTab';
import { noteSupporter, useSupporter } from './supporterStore';

const events = vi.hoisted(() => ({ track: vi.fn() }));
vi.mock('@/shared/analytics/posthog/trackEvent', () => ({ trackEvent: events.track }));

const UNTIL = '2027-02-01T00:00:00.000Z';
const LATER = '2027-03-03T00:00:00.000Z';
const PAY_URL = 'https://checkout.stripe.com/c/pay/1';
const PRODUCTS = [
  { id: 'pass7', days: 7, price: { amount: 700, currency: 'usd' } },
  { id: 'pass30', days: 30, price: { amount: 2100, currency: 'usd' } },
  { id: 'pass90', days: 90, price: { amount: 4200, currency: 'usd' } },
];
const START = { traces: 40, questions: 20 };
const A_DAY = { traces: 7, questions: 4 };

const server = {
  offer: {} as Record<string, unknown> | null,
  payment: (): Promise<Response> => Promise.resolve(Response.json({ url: PAY_URL })),
  me: null as Record<string, unknown> | null,
  /** What an answer about the offer waits for. */
  slow: Promise.resolve(),
  /** What an answer about the session waits for. */
  slowMe: Promise.resolve(),
};
const posts = vi.fn();
interface Sent {
  readonly method?: string;
  readonly body?: string;
}
const fetchMock = vi.fn(async (input: string, init?: Sent): Promise<Response> => {
  if (input === '/api/auth/me') {
    await server.slowMe;
    return Response.json({ authenticated: server.me !== null, user: server.me });
  }
  if (init?.method === 'POST') {
    posts(JSON.parse(init.body ?? 'null'));
    return server.payment();
  }
  await server.slow;
  if (server.offer === null) throw new TypeError('Failed to fetch');
  return Response.json({ products: PRODUCTS, start: START, aDay: A_DAY, ...server.offer });
});

interface FakeTab {
  closed: boolean;
  close: () => void;
  document: Document;
  location: { replace: ReturnType<typeof vi.fn> };
}
let tab: FakeTab | null;
const openTab = vi.fn((_url?: string, _target?: string) => tab as unknown as Window | null);

const USER = { userId: 'u1', provider: 'github', email: 'maker@example.com' } as const;
const signedIn = (): void => useSessionStore.setState({ status: 'authenticated', user: USER });
const stage = () => useCheckout.getState().stage;
const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const names = (): unknown[] => events.track.mock.calls.map(([name]) => name);
/** How often the server is asked in this time. */
async function asked(ms: number): Promise<number> {
  fetchMock.mockClear();
  await pass(ms);
  return fetchMock.mock.calls.length;
}
const known = (until: string, allowance?: object): void =>
  noteSupporter({ supporter: { until, allowance } }, 'questions');

function look(visible: boolean): void {
  Object.defineProperty(document, 'visibilityState', {
    configurable: true,
    value: visible ? 'visible' : 'hidden',
  });
  document.dispatchEvent(new Event('visibilitychange'));
}

let close = (): void => {};
const isFull = vi.fn();
const onLater = vi.fn();
async function open(from: 'trace' | 'deep' = 'trace', waits?: 'trace' | 'question') {
  const onSupporter = vi.fn();
  close = openCheckout({
    from,
    waits,
    onSupporter: (here, full) => {
      onSupporter(here);
      isFull(full);
    },
    onLater,
  });
  await pass(0);
  return onSupporter;
}

beforeEach(() => {
  vi.useFakeTimers({ now: Date.parse('2027-01-02T12:00:00Z') });
  vi.stubGlobal('fetch', fetchMock);
  vi.stubGlobal('open', openTab);
  resetAllStores();
  signedIn();
  server.offer = { supporter: null };
  server.payment = () => Promise.resolve(Response.json({ url: PAY_URL }));
  server.me = USER;
  server.slow = Promise.resolve();
  server.slowMe = Promise.resolve();
  window.history.replaceState(null, '', '/');
  tab = {
    closed: false,
    close: vi.fn(() => {
      if (tab) tab.closed = true;
    }),
    document: document.implementation.createHTMLDocument(),
    location: { replace: vi.fn() },
  };
  vi.clearAllMocks();
});

afterEach(() => {
  forgetCheckout();
  look(true);
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('the choices', () => {
  it('come from the server, with the middle one chosen', async () => {
    await open();
    expect(useCheckout.getState()).toMatchObject({
      offer: { products: PRODUCTS, start: START, aDay: A_DAY },
      choice: 'pass30',
      stage: { at: 'choose', note: null },
    });
    expect(events.track).toHaveBeenCalledWith('supporter_sheet', {
      from: 'trace',
      signed_in: true,
    });
  });

  it('chooses one that is on sale when the middle one is not', async () => {
    server.offer = { supporter: null, products: [PRODUCTS[0]] };
    await open();
    expect(useCheckout.getState().choice).toBe('pass7');
  });

  it('keeps the choice and the offer when a later answer leaves one out', async () => {
    await open();
    void payForChoice('designer', '');
    await pass(0);
    server.offer = { supporter: null, products: [PRODUCTS[0]] };
    await pass(3_000);
    expect(useCheckout.getState()).toMatchObject({
      offer: { products: PRODUCTS },
      choice: 'pass30',
    });
  });

  it('adds a choice whose price comes later, and leaves the choice of the maker alone', async () => {
    server.offer = { supporter: null, products: [PRODUCTS[0], PRODUCTS[2]] };
    await open();
    expect(useCheckout.getState().choice).toBe('pass7');
    void payForChoice('designer', '');
    await pass(0);
    server.offer = { supporter: null };
    await pass(3_000);
    expect(useCheckout.getState()).toMatchObject({
      offer: { products: PRODUCTS },
      choice: 'pass7',
    });
  });

  it('waits for the session before it says who saw them', async () => {
    useSessionStore.setState({ status: 'unknown', user: null });
    await open();
    expect(events.track).toHaveBeenCalledExactlyOnceWith('supporter_sheet', {
      from: 'trace',
      signed_in: true,
    });
  });

  it('says when they did not load, and loads them again', async () => {
    server.offer = null;
    await open();
    expect(useCheckout.getState()).toMatchObject({ offer: null, offerFailed: true });
    server.offer = { supporter: null };
    void reloadOffer();
    expect(useCheckout.getState().offerFailed).toBe(false);
    await pass(0);
    expect(useCheckout.getState().offer?.products).toHaveLength(3);
  });

  it('ends at once for a maker who has time already, but starts nothing with no click', async () => {
    server.offer = { supporter: { until: UNTIL } };
    const onSupporter = await open();
    expect(onSupporter).toHaveBeenCalledExactlyOnceWith(false);
    expect(useSupporter.getState().until).toBe(Date.parse(UNTIL));
    expect(names()).not.toContain('supporter_paid');
  });
});

describe('the payment', () => {
  it('opens a tab in the click, sends it to Stripe, and goes on when the time arrives', async () => {
    const onSupporter = await open();
    chooseProduct('pass7');
    void payForChoice('designer', 'Opening the payment page…');
    expect(openTab).toHaveBeenCalledTimes(1);
    expect(tab?.document.body.textContent).toBe('Opening the payment page…');
    expect(stage()).toEqual({ at: 'opening' });
    await pass(0);
    expect(posts).toHaveBeenCalledExactlyOnceWith({ tool: 'designer', product: 'pass7' });
    expect(tab?.location.replace).toHaveBeenCalledWith(PAY_URL);
    expect(stage()).toEqual({ at: 'waiting', url: PAY_URL, blocked: false, paidAt: null });

    await pass(10_000);
    expect(onSupporter).not.toHaveBeenCalled();
    server.offer = { supporter: { until: UNTIL } };
    await pass(3_000);
    expect(onSupporter).toHaveBeenCalledExactlyOnceWith(true);
    expect(useSupporter.getState().until).toBe(Date.parse(UNTIL));
    expect(names()).toEqual([
      'supporter_sheet',
      'supporter_choice',
      'supporter_checkout',
      'supporter_paid',
    ]);
    // Nothing asks again after the arrival.
    fetchMock.mockClear();
    await pass(60_000);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('names the open design, so that the tab that comes back can open it', async () => {
    window.history.replaceState(null, '', '/designer?id=d-1');
    await open();
    await payForChoice('designer', '');
    expect(posts).toHaveBeenCalledWith({ tool: 'designer', design: 'd-1', product: 'pass30' });
  });

  it('names what goes on by itself, until the maker cancels', async () => {
    const goesOn = () => useCheckout.getState().goesOn;
    await open('trace', 'trace');
    expect(goesOn()).toBeNull();
    void payForChoice('designer', '');
    await pass(0);
    expect(posts).toHaveBeenCalledWith({ tool: 'designer', product: 'pass30', waits: 'trace' });
    expect(goesOn()).toBe('trace');
    backToChoices();
    expect(goesOn()).toBeNull();
    // The page that is still open can be paid after that.
    announceReturn('paid');
    await vi.waitFor(() => expect(stage()).toMatchObject({ at: 'waiting' }));
    expect(goesOn()).toBeNull();
  });

  it('names nothing when nothing waits', async () => {
    await open('deep');
    void payForChoice('designer', '');
    expect(useCheckout.getState().goesOn).toBeNull();
  });

  it('keeps the choice that the payment page is for while the page opens', async () => {
    await open();
    void payForChoice('designer', '');
    chooseProduct('pass90');
    expect(useCheckout.getState().choice).toBe('pass30');
    await pass(0);
    backToChoices();
    chooseProduct('pass90');
    expect(useCheckout.getState().choice).toBe('pass90');
  });

  it('starts one payment for a double click', async () => {
    await open();
    void payForChoice('designer', '');
    void payForChoice('designer', '');
    await pass(0);
    void payForChoice('designer', '');
    await pass(0);
    expect(posts).toHaveBeenCalledTimes(1);
    expect(openTab).toHaveBeenCalledTimes(1);
  });

  it('adds time to the time that runs, and waits for the later end', async () => {
    const used = { usedPercent: 99, left: 0 };
    server.offer = { supporter: { until: UNTIL, allowance: used } };
    const onSupporter = await open();
    expect(onSupporter).not.toHaveBeenCalled();
    void payForChoice('layout', '');
    await pass(6_000);
    expect(onSupporter).not.toHaveBeenCalled();
    server.offer = { supporter: { until: LATER } };
    await pass(3_000);
    expect(onSupporter).toHaveBeenCalledExactlyOnceWith(true);
  });

  it('goes on for a member who buys days, whose last day does not move', async () => {
    const END = '2027-02-04T12:00:00.000Z';
    const member = (boughtUntil?: string) => ({
      supporter: {
        until: END,
        member: true,
        ...(boughtUntil === undefined ? {} : { boughtUntil }),
      },
    });
    noteSupporter(member(), 'questions');
    server.offer = member();
    const onSupporter = await open('trace', 'trace');
    expect(onSupporter).not.toHaveBeenCalled();
    void payForChoice('layout', '');
    await pass(6_000);
    expect(onSupporter).not.toHaveBeenCalled();
    server.offer = member('2027-01-09T12:00:00.000Z');
    await pass(3_000);
    expect(onSupporter).toHaveBeenCalledExactlyOnceWith(true);
    expect(stage()).toEqual({ at: 'choose', note: null });
  });

  it('waits for more bought days of a member who has some', async () => {
    const END = '2027-02-04T12:00:00.000Z';
    const member = (boughtUntil: string) => ({
      supporter: { until: END, member: true, boughtUntil, allowance: { usedPercent: 99, left: 0 } },
    });
    noteSupporter(member('2027-01-05T12:00:00.000Z'), 'traces');
    server.offer = member('2027-01-05T12:00:00.000Z');
    const onSupporter = await open();
    void payForChoice('layout', '');
    await pass(6_000);
    expect(onSupporter).not.toHaveBeenCalled();
    server.offer = member('2027-01-12T12:00:00.000Z');
    await pass(3_000);
    expect(onSupporter).toHaveBeenCalledExactlyOnceWith(true);
  });

  it('sells days to a Supporter with no end, whose time ahead is no bought time', async () => {
    const ahead = (at: string) => ({ supporter: { until: at, noEnd: true } });
    noteSupporter(ahead(UNTIL), 'questions');
    server.offer = ahead(LATER);
    const onSupporter = await open();
    expect(onSupporter).not.toHaveBeenCalled();
    expect(stage()).toEqual({ at: 'choose', note: null });
    void payForChoice('layout', '');
    await pass(6_000);
    expect(onSupporter).not.toHaveBeenCalled();
    server.offer = { supporter: { until: UNTIL } };
    await pass(3_000);
    expect(onSupporter).toHaveBeenCalledExactlyOnceWith(true);
  });

  it('ends at once for a Supporter with no end of whom the browser did not know', async () => {
    server.offer = { supporter: { until: LATER, noEnd: true } };
    expect(await open()).toHaveBeenCalledExactlyOnceWith(false);
  });

  it.each([
    ['at once', (): void => {}],
    ['after the first read of the session', () => useSessionStore.setState({ status: 'unknown' })],
  ])('sells more time to a Supporter who still has some, %s', async (_name, prepare) => {
    prepare();
    known(UNTIL, { usedPercent: 95, left: 1 });
    // The server counts in traces here, and the panel in questions.
    server.offer = { supporter: { until: UNTIL, allowance: { usedPercent: 95, left: 2 } } };
    const onSupporter = await open();
    expect(onSupporter).not.toHaveBeenCalled();
    expect(useCheckout.getState().offer?.products).toHaveLength(3);
    void payForChoice('layout', '');
    await pass(6_000);
    expect(onSupporter).not.toHaveBeenCalled();
    server.offer = { supporter: { until: LATER } };
    await pass(3_000);
    expect(onSupporter).toHaveBeenCalledExactlyOnceWith(true);
  });

  it('gives a link when the browser blocked the tab', async () => {
    tab = null;
    await open();
    void payForChoice('designer', '');
    await pass(0);
    expect(stage()).toEqual({ at: 'waiting', url: PAY_URL, blocked: true, paidAt: null });
  });

  it.each([
    ['Stripe is down', () => Promise.resolve(new Response('{}', { status: 502 }))],
    ['the maker is offline', () => Promise.reject(new TypeError('Failed to fetch'))],
    ['the address is not one', () => Promise.resolve(Response.json({ url: 'javascript:1' }))],
  ])('closes the empty tab and says so when %s', async (_name, payment) => {
    server.payment = payment;
    await open();
    chooseProduct('pass90');
    void payForChoice('designer', '');
    await pass(0);
    expect(tab?.closed).toBe(true);
    expect(stage()).toEqual({ at: 'choose', note: 'failed' });
    expect(useCheckout.getState().choice).toBe('pass90');
  });

  it('asks to sign in when the session ended', async () => {
    await open();
    server.payment = () => Promise.resolve(new Response('{}', { status: 401 }));
    server.me = null;
    void payForChoice('designer', '');
    await pass(0);
    expect(tab?.closed).toBe(true);
    expect(stage()).toEqual({ at: 'choose', note: null });
    expect(useSessionStore.getState().status).toBe('anonymous');
  });

  it('comes back to the choices when the payment was cancelled, with the same one chosen', async () => {
    await open();
    chooseProduct('pass90');
    void payForChoice('designer', '');
    await pass(0);
    announceReturn('cancelled');
    await vi.waitFor(() => expect(stage()).toEqual({ at: 'choose', note: 'cancelled' }));
    expect(useCheckout.getState().choice).toBe('pass90');
    expect(events.track).toHaveBeenLastCalledWith('supporter_cancelled', {
      product: 'pass90',
      how: 'page',
    });
  });

  it('comes back to the choices when the maker returns with no payment, and still hears of one', async () => {
    const onSupporter = await open();
    void payForChoice('designer', '');
    await pass(0);
    look(false);
    await pass(20_000);
    expect(stage().at).toBe('waiting');
    look(true);
    await pass(3_000);
    expect(stage().at).toBe('waiting');
    await pass(4_000);
    expect(stage()).toEqual({ at: 'choose', note: 'notPaid' });
    // The page that is open already serves the same choice.
    void payForChoice('designer', '');
    await pass(0);
    expect(posts).toHaveBeenCalledTimes(1);
    expect(openTab).toHaveBeenLastCalledWith(PAY_URL, '_blank');
    server.offer = { supporter: { until: UNTIL } };
    await pass(3_000);
    expect(onSupporter).toHaveBeenCalledExactlyOnceWith(true);
  });

  it.each([
    ['here', () => Promise.resolve(backToChoices())],
    [
      'on the payment page',
      () => {
        announceReturn('cancelled');
        return vi.waitFor(() => expect(stage()).toMatchObject({ note: 'cancelled' }));
      },
    ],
    [
      'on the payment page after a look at the sheet',
      async () => {
        look(false);
        look(true);
        await pass(6_000);
        expect(stage()).toMatchObject({ note: 'notPaid' });
        announceReturn('cancelled');
        await vi.waitFor(() => expect(stage()).toMatchObject({ note: 'cancelled' }));
      },
    ],
  ])('starts nothing for a payment that arrives after a cancel %s', async (_name, cancel) => {
    const onSupporter = await open();
    void payForChoice('designer', '');
    await pass(0);
    await cancel();
    server.offer = { supporter: { until: UNTIL } };
    await pass(15_000);
    expect(onSupporter).toHaveBeenCalledExactlyOnceWith(false);
  });

  it('still hears of a payment after half an hour, and starts no second one', async () => {
    const onSupporter = await open();
    void payForChoice('designer', '');
    await pass(31 * 60_000);
    expect(stage()).toEqual({ at: 'choose', note: 'notPaid' });
    expect(await asked(10 * 60_000)).toBeLessThanOrEqual(10);
    void payForChoice('designer', '');
    await pass(0);
    expect(posts).toHaveBeenCalledTimes(1);
    await pass(31 * 60_000);
    server.offer = { supporter: { until: UNTIL } };
    await pass(60_000);
    expect(onSupporter).toHaveBeenCalledExactlyOnceWith(true);
  });

  it('does not take back its thanks when the time is later than half an hour', async () => {
    await open();
    void payForChoice('designer', '');
    await pass(0);
    announceReturn('paid');
    await vi.waitFor(() => expect(stage()).toMatchObject({ paidAt: expect.any(Number) }));
    await pass(31 * 60_000);
    expect(stage()).toMatchObject({ at: 'waiting', paidAt: expect.any(Number) });
  });

  it('stops half an hour after the payment page opened when the sheet closed', async () => {
    await open();
    void payForChoice('designer', '');
    await pass(0);
    close();
    // Nobody waits in front of a closed sheet.
    expect(await asked(30_000)).toBe(2);
    await pass(31 * 60_000);
    expect(await asked(5 * 60_000)).toBe(0);
  });

  it('does not say that no payment came while the answer about it is on its way', async () => {
    const onSupporter = await open();
    void payForChoice('designer', '');
    await pass(0);
    look(false);
    await pass(1_000);
    let answer = (): void => {};
    server.slow = new Promise((resolve) => {
      answer = resolve;
    });
    look(true);
    await pass(10_000);
    expect(stage().at).toBe('waiting');
    server.offer = { supporter: { until: UNTIL } };
    answer();
    await pass(0);
    expect(onSupporter).toHaveBeenCalledExactlyOnceWith(true);
    expect(names()).not.toContain('supporter_cancelled');
  });

  it('leaves a second return to its own check when the first one is slow', async () => {
    await open();
    void payForChoice('designer', '');
    await pass(0);
    look(false);
    await pass(1_000);
    let answer = (): void => {};
    server.slow = new Promise((resolve) => {
      answer = resolve;
    });
    look(true);
    await pass(7_000);
    look(false);
    look(true);
    server.slow = Promise.resolve();
    answer();
    await pass(1_000);
    expect(stage().at).toBe('waiting');
    expect(names()).not.toContain('supporter_cancelled');
    await pass(6_000);
    expect(stage()).toEqual({ at: 'choose', note: 'notPaid' });
  });

  it('stays when the maker only looks in for a moment', async () => {
    await open();
    void payForChoice('designer', '');
    await pass(0);
    look(false);
    look(true);
    await pass(2_000);
    look(false);
    await pass(20_000);
    expect(stage().at).toBe('waiting');
  });

  it('says that the payment is there while the time is late, and does not give up', async () => {
    const onSupporter = await open();
    void payForChoice('designer', '');
    await pass(0);
    look(false);
    announceReturn('paid');
    await vi.waitFor(() =>
      expect(stage()).toMatchObject({ at: 'waiting', paidAt: expect.any(Number) })
    );
    look(true);
    await pass(60_000);
    expect(stage().at).toBe('waiting');
    server.offer = { supporter: { until: UNTIL } };
    await pass(3_000);
    expect(onSupporter).toHaveBeenCalledExactlyOnceWith(true);
  });

  it('waits on while the maker is offline', async () => {
    const onSupporter = await open();
    void payForChoice('designer', '');
    await pass(0);
    server.offer = null;
    await pass(9_000);
    expect(stage().at).toBe('waiting');
    server.offer = { supporter: { until: UNTIL } };
    await pass(3_000);
    expect(onSupporter).toHaveBeenCalledExactlyOnceWith(true);
  });

  it('goes back to the choices when the maker signs out in another tab', async () => {
    await open();
    void payForChoice('designer', '');
    await pass(0);
    useSessionStore.setState({ status: 'anonymous', user: null });
    expect(stage()).toEqual({ at: 'choose', note: null });
    // Another account gets a payment page of its own.
    useSessionStore.setState({ status: 'authenticated', user: { ...USER, userId: 'u2' } });
    await pass(0);
    void payForChoice('designer', '');
    await pass(0);
    expect(posts).toHaveBeenCalledTimes(2);
  });

  it('drops an answer about the account before', async () => {
    let answer = (): void => {};
    server.slow = new Promise((resolve) => {
      answer = resolve;
    });
    const onSupporter = await open();
    server.slow = Promise.resolve();
    useSessionStore.setState({ user: { ...USER, userId: 'u2' } });
    await pass(0);
    server.offer = { supporter: { until: UNTIL } };
    answer();
    await pass(0);
    expect(onSupporter).not.toHaveBeenCalled();
    expect(useSupporter.getState().until).toBeNull();
  });

  it('asks nothing more after a sign-out with the sheet closed', async () => {
    await open();
    void payForChoice('designer', '');
    await pass(0);
    close();
    useSessionStore.setState({ status: 'anonymous', user: null });
    expect(await asked(5 * 60_000)).toBe(0);
  });

  it('runs nothing for a maker who closed the sheet, but learns of the payment', async () => {
    const onSupporter = await open();
    void payForChoice('designer', '');
    await pass(0);
    close();
    server.offer = { supporter: { until: UNTIL } };
    await pass(15_000);
    expect(onSupporter).not.toHaveBeenCalled();
    expect(useSupporter.getState().until).toBe(Date.parse(UNTIL));
    expect(onLater).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['full after a payment', { until: UNTIL }, true],
    ['not full for a member', { until: UNTIL, member: true, boughtUntil: UNTIL }, false],
    ['not full for a gift', { until: UNTIL, noEnd: true, boughtUntil: UNTIL }, false],
    ['not full with a notice', { until: UNTIL, allowance: { left: 3 } }, false],
  ])('calls the allowance %s', async (_what, supporter, full) => {
    await open();
    void payForChoice('designer', '');
    await pass(0);
    server.offer = { supporter };
    await pass(3_000);
    expect(isFull).toHaveBeenCalledExactlyOnceWith(full);
    expect(onLater).not.toHaveBeenCalled();
  });

  it('calls the allowance full when the first word of the account comes after the payment', async () => {
    server.offer = { supporter: undefined };
    await open();
    void payForChoice('designer', '');
    await pass(0);
    server.offer = { supporter: { until: UNTIL } };
    await pass(3_000);
    expect(isFull).toHaveBeenCalledExactlyOnceWith(true);
  });

  it('calls the allowance not full for time that the account had before', async () => {
    server.offer = { supporter: { until: UNTIL } };
    await open();
    expect(isFull).toHaveBeenCalledExactlyOnceWith(false);
  });

  it('ends in a tab where nobody pressed anything, but starts nothing there', async () => {
    const onSupporter = await open();
    server.offer = { supporter: { until: UNTIL } };
    announceReturn('paid');
    await pass(0);
    expect(onSupporter).toHaveBeenCalledExactlyOnceWith(false);
  });

  it('starts nothing when another account signs in after the click', async () => {
    const onSupporter = await open();
    await payForChoice('designer', 'Opening');
    server.offer = { supporter: { until: UNTIL } };
    useSessionStore.setState({ user: { ...USER, userId: 'u2' } });
    await pass(0);
    expect(onSupporter).toHaveBeenCalledExactlyOnceWith(false);
  });

  it('closes the empty tab when the sheet closes before Stripe answers', async () => {
    let answer = (_response: Response): void => {};
    server.payment = () => new Promise((resolve) => (answer = resolve));
    await open();
    void payForChoice('designer', '');
    await pass(0);
    close();
    answer(Response.json({ url: PAY_URL }));
    await pass(0);
    expect(tab?.closed).toBe(true);
    expect(tab?.location.replace).not.toHaveBeenCalled();
  });
});

describe('the sign-in', () => {
  beforeEach(() => {
    server.me = null;
    useSessionStore.setState({ status: 'anonymous', user: null });
  });

  it('opens a tab, and comes back to the same choice', async () => {
    await open();
    chooseProduct('pass90');
    signInForChoice('github');
    expect(openTab).toHaveBeenCalledExactlyOnceWith('/api/auth/login/github', '_blank');
    expect(stage()).toEqual({ at: 'signIn', url: '/api/auth/login/github', blocked: false });
    server.me = USER;
    announceReturn('signedIn');
    await vi.waitFor(() => expect(useSessionStore.getState().status).toBe('authenticated'));
    expect(stage()).toEqual({ at: 'choose', note: null });
    expect(useCheckout.getState().choice).toBe('pass90');
  });

  it('sees the sign-in also when no tab tells of it', async () => {
    await open();
    signInForChoice('google');
    server.me = USER;
    await pass(3_000);
    expect(useSessionStore.getState().status).toBe('authenticated');
    expect(stage()).toEqual({ at: 'choose', note: null });
  });

  it.each([
    ['the sheet closes after it', () => close()],
    ['the maker looks at the choices after it', (): void => {}],
  ])('has nothing to wait for when %s', async (_name, then) => {
    await open();
    signInForChoice('google');
    server.me = USER;
    await pass(3_000);
    expect(stage()).toEqual({ at: 'choose', note: null });
    then();
    expect(await asked(5 * 60_000)).toBe(0);
  });

  it('has nothing to wait for after a cancel', async () => {
    await open();
    signInForChoice('google');
    backToChoices();
    expect(await asked(5 * 60_000)).toBe(0);
  });

  it('says nothing of a payment when it takes longer than half an hour', async () => {
    await open();
    signInForChoice('google');
    await pass(31 * 60_000);
    expect(stage()).toEqual({ at: 'choose', note: null });
  });

  it('hears of another account that signed in while a payment waits, and sends nothing', async () => {
    signedIn();
    const onSupporter = await open();
    void payForChoice('designer', '');
    await pass(0);
    server.me = { ...USER, userId: 'u2' };
    announceReturn('signedIn');
    await vi.waitFor(() => expect(useSessionStore.getState().user?.userId).toBe('u2'));
    expect(stage()).toEqual({ at: 'choose', note: null });
    server.offer = { supporter: { until: UNTIL } };
    void reloadOffer();
    await pass(0);
    expect(onSupporter).toHaveBeenCalledExactlyOnceWith(false);
  });

  it.each([
    ['bought days', { until: UNTIL }],
    ['a membership', { until: UNTIL, member: true }],
    ['a gift with no end', { until: LATER, noEnd: true }],
  ])('goes on at once when the account is a Supporter already, by %s', async (_name, supporter) => {
    const onSupporter = await open('trace', 'trace');
    signInForChoice('google');
    // The session names the time before the checkout hears of the account.
    server.me = { ...USER, supporter };
    server.offer = { supporter };
    await pass(3_000);
    expect(onSupporter).toHaveBeenCalledExactlyOnceWith(true);
    expect(stage()).toEqual({ at: 'choose', note: null });
  });

  it('stays on the choices after a sign-in when the allowance of the account is used up', async () => {
    const supporter = { until: UNTIL, allowance: { usedPercent: 100, left: 0 } };
    const onSupporter = await open('trace', 'trace');
    signInForChoice('google');
    server.me = { ...USER, supporter: { until: UNTIL } };
    server.offer = { supporter };
    await pass(3_000);
    expect(onSupporter).not.toHaveBeenCalled();
    expect(stage()).toEqual({ at: 'choose', note: null });
  });

  it('keeps the payment when the first read of the session ends after the click', async () => {
    useSessionStore.setState({ status: 'unknown', user: null });
    server.me = USER;
    let answerMe = (): void => {};
    server.slowMe = new Promise((resolve) => {
      answerMe = resolve;
    });
    const onSupporter = await open('trace', 'trace');
    void payForChoice('designer', '');
    await pass(0);
    answerMe();
    await pass(0);
    expect(useSessionStore.getState().status).toBe('authenticated');
    expect(useCheckout.getState()).toMatchObject({
      stage: { at: 'waiting', url: PAY_URL },
      goesOn: 'trace',
    });
    server.offer = { supporter: { until: UNTIL } };
    await pass(3_000);
    expect(onSupporter).toHaveBeenCalledExactlyOnceWith(true);
  });

  it('takes the prices that were on their way during the first read of the session', async () => {
    useSessionStore.setState({ status: 'unknown', user: null });
    server.me = USER;
    let answer = (): void => {};
    server.slow = new Promise((resolve) => {
      answer = resolve;
    });
    await open();
    expect(useSessionStore.getState().status).toBe('authenticated');
    server.offer = { supporter: null };
    fetchMock.mockClear();
    answer();
    await pass(0);
    expect(useCheckout.getState().offer?.products).toHaveLength(3);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('reads the session on a page that nobody asked for it yet', async () => {
    useSessionStore.setState({ status: 'unknown', user: null });
    await open();
    expect(useSessionStore.getState().status).toBe('anonymous');
  });
});
