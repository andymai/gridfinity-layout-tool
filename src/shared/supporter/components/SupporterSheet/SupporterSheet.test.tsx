import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useSessionStore } from '@/core/sync/session/useSession';
import { useToastStore } from '@/core/store/toast';
import { resetAllStores } from '@/test/testUtils';
import { useCheckout } from '../../checkout';
import type { CheckoutStage } from '../../checkout';
import type * as Checkout from '../../checkout';
import { useSupporter } from '../../supporterStore';
import { SupporterSheet } from '.';

const flow = vi.hoisted(() => ({
  arrive: (_here: boolean): void => {},
  close: vi.fn(),
  open: vi.fn(),
  pay: vi.fn(),
  signIn: vi.fn(),
  back: vi.fn(),
  reload: vi.fn(),
}));
vi.mock('../../checkout', async (importOriginal) => ({
  ...(await importOriginal<typeof Checkout>()),
  openCheckout: (asked: { from: string; onSupporter: (here: boolean) => void }) => {
    flow.open(asked.from);
    flow.arrive = asked.onSupporter;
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
    const dialog = screen.getByRole('dialog', { name: 'Become a Supporter' });
    expect(dialog).toHaveTextContent('The AI costs money for each use.');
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
    expect(dialog.textContent).not.toMatch(/\bpass\b|credit|unlimited|token/i);
  });

  it('names the choice and its price on the button, and pays in the click', () => {
    show();
    fireEvent.click(radio(/90 days/));
    fireEvent.click(screen.getByRole('button', { name: 'Get 90 days for $42' }));
    expect(flow.pay).toHaveBeenCalledExactlyOnceWith('designer', 'Opening the payment page…');
  });

  it.each([
    ['ArrowRight', /90 days/],
    ['ArrowDown', /90 days/],
    ['ArrowLeft', /7 days/],
    ['ArrowUp', /7 days/],
    ['End', /90 days/],
    ['Home', /7 days/],
  ])('moves the choice and the focus with %s', (key, name) => {
    show();
    const usual = radio(/30 days/);
    usual.focus();
    fireEvent.keyDown(usual, { key });
    expect(radio(name)).toBeChecked();
    expect(radio(name)).toHaveFocus();
    expect(screen.getAllByRole('radio').filter((item) => item.tabIndex === 0)).toHaveLength(1);
  });

  it('goes around at the ends', () => {
    show();
    fireEvent.click(radio(/90 days/));
    fireEvent.keyDown(radio(/90 days/), { key: 'ArrowRight' });
    expect(radio(/7 days/)).toBeChecked();
  });

  it('keeps the place of the choices while the prices load, and takes no payment', () => {
    show(null);
    expect(screen.queryByRole('radio')).toBeNull();
    expect(screen.getByRole('dialog').querySelector('[aria-busy="true"]')).not.toBeNull();
    expect(screen.getByRole('button', { name: 'Become a Supporter' })).toBeDisabled();
  });

  it('offers to load them again when they did not', () => {
    show(null);
    act(() => useCheckout.setState({ offerFailed: true }));
    expect(screen.getByRole('alert')).toHaveTextContent('The choices did not load.');
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(flow.reload).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['failed', 'The payment page did not open. Try again.'],
    ['cancelled', 'The payment was cancelled, and nothing was charged.'],
    ['notPaid', 'No payment arrived yet. If you paid, this goes on by itself.'],
  ] as const)('says why it came back after %s', (note, text) => {
    show();
    stage({ at: 'choose', note });
    expect(screen.getByRole('status')).toHaveTextContent(text);
  });

  it('calls it more time for a maker who is a Supporter already', () => {
    useSupporter.setState({ sold: true, until: Date.now() + 86_400_000 });
    show();
    expect(screen.getByRole('dialog', { name: 'Add Supporter time' })).toBeInTheDocument();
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
      'The payment page is open in a new tab. Pay there for 30 days ($21). This goes on by itself when the payment arrives.'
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
  });

  it('thanks for a payment whose time is late, and says so after a while', () => {
    vi.useFakeTimers();
    show();
    stage({ ...waiting, paidAt: Date.now() });
    const status = screen.getByRole('status');
    expect(status).toHaveTextContent('Thank you! Your payment arrived.');
    expect(status).toHaveTextContent('Your Supporter time follows in a moment.');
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

describe('SupporterSheet, the end', () => {
  it('thanks, closes and runs what waited', () => {
    show();
    useSupporter.setState({ sold: true, until: Date.parse('2027-02-01T12:00:00Z') });
    act(() => flow.arrive(true));
    expect(onSupporter).toHaveBeenCalledExactlyOnceWith(true);
    expect(useToastStore.getState().toasts.map(({ message }) => message)).toEqual([
      expect.stringMatching(/^Thank you! You are a Supporter until Feb.1,.2027\.$/),
    ]);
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
