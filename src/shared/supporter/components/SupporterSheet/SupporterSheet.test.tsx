import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useSessionStore } from '@/core/sync/session/useSession';
import { useToastStore } from '@/core/store/toast';
import { resetAllStores } from '@/test/testUtils';
import { useCheckout } from '../../checkout';
import type { CheckoutStage } from '../../checkout';
import type * as Checkout from '../../checkout';
import { useSupporter } from '../../supporterStore';
import { SupporterSheet } from '.';

const flow = vi.hoisted(() => ({
  arrive: (_here: boolean, _full: boolean): void => {},
  later: (): void => {},
  close: vi.fn(),
  open: vi.fn(),
  pay: vi.fn(),
  signIn: vi.fn(),
  back: vi.fn(),
  reload: vi.fn(),
}));
vi.mock('../../checkout', async (importOriginal) => ({
  ...(await importOriginal<typeof Checkout>()),
  openCheckout: (asked: Parameters<typeof Checkout.openCheckout>[0]) => {
    flow.open(asked.from);
    flow.arrive = asked.onSupporter;
    flow.later = asked.onLater;
    return flow.close;
  },
  payForChoice: flow.pay,
  signInForChoice: flow.signIn,
  backToChoices: flow.back,
  reloadOffer: flow.reload,
}));

const OFFER: Checkout.Offer = {
  products: [
    { id: 'pass7', days: 7, price: { amount: 700, currency: 'usd' } },
    { id: 'pass30', days: 30, price: { amount: 2100, currency: 'usd' } },
    { id: 'pass90', days: 90, price: { amount: 4200, currency: 'usd' } },
  ],
  start: { traces: 40, questions: 20 },
  aDay: { traces: 7, questions: 4 },
};
const PAY_URL = 'https://checkout.stripe.com/c/pay/1';
const waiting = { at: 'waiting', url: PAY_URL, blocked: false, paidAt: null } as const;

const onClose = vi.fn();
const onSupporter = vi.fn();
const show = (offer: Checkout.Offer | null = OFFER) => {
  useCheckout.setState({ offer });
  return render(
    <SupporterSheet tool="designer" from="trace" onClose={onClose} onSupporter={onSupporter}>
      The photo goes to Anthropic.
    </SupporterSheet>
  );
};
const stage = (next: CheckoutStage): void => act(() => useCheckout.setState({ stage: next }));
const radio = (name: RegExp) => screen.getByRole('radio', { name });
const buttons = (): (string | null)[] =>
  screen
    .getAllByRole('button')
    .map((button) => button.getAttribute('aria-label') ?? button.textContent);

beforeEach(() => {
  vi.clearAllMocks();
  resetAllStores();
  useCheckout.setState(useCheckout.getInitialState(), true);
  useSessionStore.setState({
    status: 'authenticated',
    user: { userId: 'u1', provider: 'github', email: 'maker@example.com' },
  });
});

describe('SupporterSheet, the choices', () => {
  it('says why it costs money, and shows three choices with the usual one chosen', () => {
    show();
    const dialog = screen.getByRole('dialog', { name: 'Get an AI Pass' });
    expect(dialog).toHaveTextContent('The AI costs money for each use.');
    expect(dialog).toHaveTextContent(
      'Enough for about 40 traces or 20 questions at the start, and about 7 traces or 4 questions more each day.'
    );
    expect(dialog).toHaveTextContent('One payment, no renewal.');
    expect(dialog).toHaveTextContent('The photo goes to Anthropic.');
    expect(screen.getAllByRole('radio').map((item) => item.getAttribute('aria-checked'))).toEqual([
      'false',
      'true',
      'false',
    ]);
    expect(radio(/30 days.*\$21.*Usual choice/)).toBeChecked();
    expect(flow.open).toHaveBeenCalledExactlyOnceWith('trace');
    // The words that the product never uses.
    expect(dialog.textContent).not.toMatch(/credit|unlimited|subscription|token|\bsupporter\b/i);
  });

  it('says that a gift on Ko-fi gives the same, with the link, what members get and what to do with another email', () => {
    show();
    const line = screen.getByText(/a gift of the same amount gives the same days/);
    expect(line).toHaveTextContent(
      'Or give on Ko-fi: a gift of the same amount gives the same days, and a monthly membership gives you an AI Pass while it runs, with about half of each payment for your AI. Sign in here with the email you used on Ko-fi. If you used another one, reply to your Ko-fi receipt, and the days are added by hand.'
    );
    const link = within(line).getByRole('link', { name: 'Ko-fi' });
    expect(link).toHaveAttribute('href', 'https://ko-fi.com/andyaragon');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  });

  it('says to sign in again when a Ko-fi gift waits for this account, and not otherwise', () => {
    const line = 'A Ko-fi gift is waiting for you. Sign out and sign in again to get it.';
    const { unmount } = show();
    expect(screen.queryByText(line)).toBeNull();
    unmount();
    useSessionStore.setState({
      user: { userId: 'u1', provider: 'github', email: 'maker@example.com', signInAgain: true },
    });
    show();
    expect(screen.getByText(line)).toBeInTheDocument();
  });

  it('names the choice and its price on the button, and pays in the click', () => {
    show();
    fireEvent.click(radio(/90 days/));
    fireEvent.click(screen.getByRole('button', { name: 'Get 90 days for $42' }));
    expect(flow.pay).toHaveBeenCalledExactlyOnceWith('designer', 'Opening the payment page…');
  });

  it('keeps the place of the choices while the prices load, and takes no payment', () => {
    show(null);
    expect(screen.queryByRole('radio')).toBeNull();
    expect(screen.getByRole('dialog').querySelector('[aria-busy="true"]')).not.toBeNull();
    expect(buttons()).toEqual(['Close']);
  });

  it('offers to load them again when they did not, and nothing to pay with', () => {
    show(null);
    act(() => useCheckout.setState({ offerFailed: true }));
    expect(screen.getByRole('alert')).toHaveTextContent('The choices did not load.');
    expect(buttons()).toEqual(['Close', 'Retry']);
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(flow.reload).toHaveBeenCalledTimes(1);
  });

  it('keeps the focus in the sheet from Retry to the choice', () => {
    const prices = (state: object): void => act(() => useCheckout.setState(state));
    show(null);
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveFocus();
    prices({ offerFailed: true });
    // The maker did not press anything yet, so the sheet still has it.
    expect(dialog).toHaveFocus();
    screen.getByRole('button', { name: 'Retry' }).focus();
    prices({ offerFailed: false });
    expect(dialog).toContainElement(document.activeElement as HTMLElement);
    prices({ offerFailed: true });
    expect(screen.getByRole('button', { name: 'Retry' })).toHaveFocus();
    prices({ offerFailed: false });
    prices({ offer: OFFER });
    expect(radio(/30 days/)).toHaveFocus();
  });

  it('takes the focus from no control when the prices come late', () => {
    show(null);
    const close = screen.getByRole('button', { name: 'Close' });
    close.focus();
    act(() => useCheckout.setState({ offer: OFFER }));
    expect(close).toHaveFocus();
  });

  it.each([
    ['failed', 'The payment page did not open. Try again.'],
    ['cancelled', 'The payment was cancelled, and nothing was charged.'],
    ['notPaid', 'No payment arrived yet. If you paid, wait here, and your days are added.'],
  ] as const)('says why it came back after %s', (note, text) => {
    show();
    stage({ at: 'choose', note });
    expect(screen.getByRole('status')).toHaveTextContent(text);
  });

  it('says what a payment that comes late still starts', () => {
    show();
    act(() => useCheckout.setState({ goesOn: 'trace' }));
    stage({ at: 'choose', note: 'notPaid' });
    expect(screen.getByRole('status')).toHaveTextContent(
      'If you paid, wait here, and your photo is traced.'
    );
  });

  it('calls it more time for a maker who is a Supporter already', () => {
    useSupporter.setState({ until: Date.now() + 86_400_000 });
    show();
    expect(screen.getByRole('dialog', { name: 'Add AI Pass days' })).toBeInTheDocument();
  });

  it('asks for the sign-in in place of the payment', () => {
    useSessionStore.setState({ status: 'anonymous', user: null });
    show();
    expect(screen.getByRole('dialog')).toHaveTextContent('Sign in first');
    expect(screen.queryByRole('button', { name: /^Get / })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Sign in with Google' }));
    fireEvent.click(screen.getByRole('button', { name: 'Sign in with GitHub' }));
    expect(flow.signIn.mock.calls).toEqual([['google'], ['github']]);
  });
});

describe('SupporterSheet, the wait', () => {
  it('says where the payment page is, keeps the choice in view, and gives both ways on', () => {
    show();
    stage(waiting);
    expect(screen.getByRole('status')).toHaveTextContent(
      'The payment page is open in a new tab. Pay there for 30 days ($21). Your days are added when the payment arrives.'
    );
    const link = screen.getByRole('link', { name: 'Open the payment page again' });
    expect(link).toHaveAttribute('href', PAY_URL);
    expect(link).toHaveAttribute('target', '_blank');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(flow.back).toHaveBeenCalledTimes(1);
    // The choices keep their place, so the sheet does not jump, but nobody can reach them.
    expect(screen.queryByRole('radio')).toBeNull();
  });

  it('moves the focus into the wait and back to the choice', () => {
    show();
    screen.getByRole('button', { name: /^Get / }).focus();
    stage(waiting);
    expect(screen.getByRole('link', { name: 'Open the payment page again' })).toHaveFocus();
    stage({ at: 'choose', note: 'cancelled' });
    expect(radio(/30 days/)).toHaveFocus();
  });

  it('gives a plain way to the page when the browser blocked the tab', () => {
    show();
    stage({ ...waiting, blocked: true });
    expect(screen.getByRole('status')).toHaveTextContent(
      'Your browser did not open the payment page'
    );
    expect(screen.getByRole('link', { name: 'Open the payment page' })).toHaveAttribute(
      'href',
      PAY_URL
    );
  });

  it('shows that the payment page is on its way, with no second press', () => {
    show();
    stage({ at: 'opening' });
    const button = screen.getByRole('button', { name: /Opening the payment page/ });
    expect(button).toBeDisabled();
    fireEvent.click(radio(/90 days/));
    expect(radio(/30 days/)).toBeChecked();
  });

  it('thanks for a payment whose time is late, and says so after a while', () => {
    vi.useFakeTimers();
    show();
    stage({ ...waiting, paidAt: Date.now() });
    const status = screen.getByRole('status');
    expect(status).toHaveTextContent('Thank you! Your payment arrived.');
    expect(status).toHaveTextContent('Your AI Pass follows in a moment.');
    expect(screen.queryByRole('link')).toBeNull();
    act(() => {
      vi.advanceTimersByTime(31_000);
    });
    expect(status).toHaveTextContent('This takes longer than usual.');
    vi.useRealTimers();
  });

  it('waits for the sign-in with the same shape', () => {
    useSessionStore.setState({ status: 'anonymous', user: null });
    show();
    stage({ at: 'signIn', url: '/api/auth/login/github', blocked: false });
    expect(screen.getByRole('status')).toHaveTextContent('The sign-in page is open in a new tab.');
    const link = screen.getByRole('link', { name: 'Open the sign-in page again' });
    // The tab must start with this tab's storage, which marks it as one for a sign-in.
    expect(link).toHaveAttribute('rel', 'opener');
  });
});

describe('SupporterSheet, a press that the maker aimed at Cancel', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());
  const press = (name: string): void => void fireEvent.click(screen.getByRole('button', { name }));

  it.each(['notPaid', null] as const)(
    'opens no payment page when the choices just took its place (%s)',
    (note) => {
      show();
      stage(waiting);
      act(() => vi.advanceTimersByTime(6_000));
      stage({ at: 'choose', note });
      press('Get 30 days for $21');
      act(() => vi.advanceTimersByTime(400));
      press('Get 30 days for $21');
      expect(flow.pay).not.toHaveBeenCalled();
      act(() => vi.advanceTimersByTime(300));
      press('Get 30 days for $21');
      expect(flow.pay).toHaveBeenCalledTimes(1);
    }
  );

  it('opens no sign-in page either', () => {
    useSessionStore.setState({ status: 'anonymous', user: null });
    show();
    stage({ at: 'signIn', url: '/api/auth/login', blocked: false });
    stage({ at: 'choose', note: null });
    press('Sign in with Google');
    press('Sign in with GitHub');
    expect(flow.signIn).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(700));
    press('Sign in with GitHub');
    expect(flow.signIn).toHaveBeenCalledExactlyOnceWith('github');
  });

  it('tries again at once when the payment page did not open', () => {
    show();
    stage({ at: 'opening' });
    stage({ at: 'choose', note: 'failed' });
    press('Get 30 days for $21');
    expect(flow.pay).toHaveBeenCalledTimes(1);
  });
});

describe('SupporterSheet, the end', () => {
  it('thanks in place of the choices, and runs what waited', () => {
    show();
    useSupporter.setState({ until: Date.parse('2027-02-01T12:00:00Z') });
    act(() => flow.arrive(true, true));
    expect(onSupporter).toHaveBeenCalledExactlyOnceWith(true);
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog', { name: 'Thank you!' })).toBeInTheDocument();
    expect(useToastStore.getState().toasts).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('keeps what it said when the account signs out in another tab', () => {
    show();
    useSupporter.setState({ until: Date.parse('2027-12-31T12:00:00Z'), noEnd: true });
    act(() => flow.arrive(false, false));
    act(() => useSessionStore.setState({ status: 'anonymous', user: null }));
    expect(screen.getByRole('dialog')).toHaveTextContent('You have an AI Pass.');
  });

  it.each([
    [
      'a Supporter with days',
      { until: Date.parse('2027-02-01T12:00:00Z') },
      /^Thank you! Your AI Pass runs until Feb.1,.2027\.$/,
    ],
    [
      'a Supporter by a gift, whose time has no end',
      { until: Date.parse('2027-12-31T12:00:00Z'), noEnd: true },
      /^Thank you! You have an AI Pass\.$/,
    ],
    [
      'a member',
      { until: Date.parse('2027-12-31T12:00:00Z'), member: true },
      /^Thank you! You have an AI Pass with your Ko-fi membership\.$/,
    ],
  ])('thanks %s with a toast after the sheet closed', (_name, time, message) => {
    const { unmount } = show();
    unmount();
    useSupporter.setState(time);
    act(() => flow.later());
    expect(useToastStore.getState().toasts.map((toast) => toast.message)).toEqual([
      expect.stringMatching(message),
    ]);
    expect(onSupporter).not.toHaveBeenCalled();
  });

  it('closes with Escape and with its button, and ends the flow', () => {
    const { unmount } = show();
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Close' }));
    expect(onClose).toHaveBeenCalledTimes(2);
    unmount();
    expect(flow.close).toHaveBeenCalledTimes(1);
  });
});
