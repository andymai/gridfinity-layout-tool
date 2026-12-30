import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { useSessionStore } from '@/core/sync/session/useSession';
import { trackAskAiBuyCredits, trackAskAiCreditsOffer } from '@/shared/analytics/posthog/events';
import type * as events from '@/shared/analytics/posthog/events';
import { resetAllStores } from '@/test/testUtils';
import { useAskAiStore } from '../../store/askAiStore';
import { openPayment, signInToBuy } from '../../utils/buyCredits';
import type * as buy from '../../utils/buyCredits';
import { AskAiCreditsOffer } from './AskAiCreditsOffer';

vi.mock('@/shared/analytics/posthog/events', async (original) => ({
  ...(await original<typeof events>()),
  trackAskAiBuyCredits: vi.fn(),
  trackAskAiCreditsOffer: vi.fn(),
}));
vi.mock('../../utils/buyCredits', async (original) => ({
  ...(await original<typeof buy>()),
  openPayment: vi.fn(),
  signInToBuy: vi.fn(),
}));

const press = (name: string) =>
  act(async () => {
    fireEvent.click(screen.getByRole('button', { name }));
    await Promise.resolve();
  });

beforeEach(() => {
  resetAllStores();
  vi.clearAllMocks();
  vi.mocked(openPayment).mockResolvedValue('left');
  vi.mocked(signInToBuy).mockResolvedValue('left');
  useAskAiStore.setState({ credits: { onSale: true, left: 1, open: true } });
  useSessionStore.setState({ status: 'authenticated' });
});

describe('AskAiCreditsOffer', () => {
  // First, because the page counts each place one time.
  it('counts one time in each place that it showed, when it knows if the reader signed in', () => {
    useSessionStore.setState({ status: 'unknown' });
    render(<AskAiCreditsOffer tool="layout" from="menu" />);
    expect(trackAskAiCreditsOffer).not.toHaveBeenCalled();
    act(() => useSessionStore.setState({ status: 'anonymous' }));
    act(() => useSessionStore.setState({ status: 'authenticated' }));
    for (const from of ['menu', 'rest', 'menu', 'rest'] as const) {
      render(<AskAiCreditsOffer tool="layout" from={from} />).unmount();
    }
    expect(vi.mocked(trackAskAiCreditsOffer).mock.calls).toEqual([
      [{ tool: 'layout', from: 'menu', signed_in: false }],
      [{ tool: 'layout', from: 'rest', signed_in: true }],
    ]);
  });

  it('names the pack, its price and what a question uses', () => {
    render(<AskAiCreditsOffer tool="layout" from="rest" />);
    expect(screen.getByText('25 credits for $5')).toBeInTheDocument();
    expect(
      screen.getByText('A question uses 1 on Standard and 2 on Deep. Credits never expire.')
    ).toBeInTheDocument();
    expect(
      screen.getByText('Bad answer? A thumbs down gives its credits back, up to 3 times a month.')
    ).toBeInTheDocument();
  });

  it.each([
    ['authenticated', 'Buy 25 credits'],
    ['anonymous', 'Sign in with Google'],
  ] as const)('links to the terms above the first button of a reader who is %s', (status, name) => {
    useSessionStore.setState({ status });
    render(<AskAiCreditsOffer tool="layout" from="rest" />);
    const link = screen.getByRole('link', { name: 'Terms of Service' });
    expect(link).toHaveAttribute('href', '/terms');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link.parentElement).toHaveTextContent(
      /^By buying credits, you agree to the Terms of Service\.$/
    );
    expect(link.compareDocumentPosition(screen.getByRole('button', { name }))).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING
    );
  });

  it('goes to the payment page one time, and works again when the browser shows this page again', async () => {
    render(<AskAiCreditsOffer tool="designer" from="menu" deep />);
    await press('Buy 25 credits');
    expect(openPayment).toHaveBeenCalledExactlyOnceWith('designer', { had: 1, deep: true });
    expect(trackAskAiBuyCredits).toHaveBeenCalledExactlyOnceWith({
      tool: 'designer',
      from: 'menu',
      signed_in: true,
    });
    expect(screen.getByRole('button', { name: 'Opening the payment page…' })).toBeDisabled();
    act(() => window.dispatchEvent(new Event('pageshow')));
    expect(screen.getByRole('button', { name: 'Buy 25 credits' })).toBeEnabled();
  });

  it('says that the payment page did not open, and lets the reader try again', async () => {
    vi.mocked(openPayment).mockResolvedValue('failed');
    render(<AskAiCreditsOffer tool="layout" from="rest" />);
    await press('Buy 25 credits');
    expect(screen.getByRole('alert')).toHaveTextContent(
      'The payment page did not open. Try again.'
    );
    expect(screen.getByRole('button', { name: 'Buy 25 credits' })).toBeEnabled();
  });

  it('can be pressed again, with no word of a failure, when the reader stays', async () => {
    vi.mocked(openPayment).mockResolvedValue('here');
    render(<AskAiCreditsOffer tool="layout" from="rest" />);
    await press('Buy 25 credits');
    expect(screen.getByRole('button', { name: 'Buy 25 credits' })).toBeEnabled();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('asks a reader without an account to sign in first', async () => {
    useSessionStore.setState({ status: 'anonymous' });
    useAskAiStore.setState({ credits: { onSale: true, left: 0, open: true } });
    render(<AskAiCreditsOffer tool="layout" from="rest" />);
    expect(screen.queryByRole('button', { name: 'Buy 25 credits' })).not.toBeInTheDocument();
    await press('Sign in with GitHub');
    expect(signInToBuy).toHaveBeenCalledExactlyOnceWith('github', { had: 0, deep: false });
    expect(trackAskAiBuyCredits).toHaveBeenCalledWith(
      expect.objectContaining({ signed_in: false })
    );
  });

  it('tells a signed-out reader on Deep that the sign-in gives a free question', () => {
    const text = 'Sign in to ask your free question, or to buy credits.';
    useSessionStore.setState({ status: 'anonymous' });
    useAskAiStore.setState({ credits: { onSale: true, left: 0, open: true, trial: 'signIn' } });
    const { rerender } = render(<AskAiCreditsOffer tool="layout" from="menu" deep />);
    expect(screen.getByText(text)).toBeInTheDocument();
    rerender(<AskAiCreditsOffer tool="layout" from="menu" />);
    expect(screen.queryByText(text)).toBeNull();
  });
});
