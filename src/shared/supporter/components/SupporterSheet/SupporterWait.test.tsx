import { createEvent, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetAllStores } from '@/test/testUtils';
import { useCheckout } from '../../checkout';
import { returnKind } from '../../returnTab';
import { SupporterWait } from './SupporterWait';
import type { WaitStage } from './SupporterWait';

const PAY: WaitStage = {
  at: 'waiting',
  url: 'https://checkout.stripe.com/c/pay/1',
  blocked: false,
  paidAt: null,
};
const SIGN_IN: WaitStage = { at: 'signIn', url: '/api/auth/login/github', blocked: false };

const openTab = vi.fn<() => Window | null>();
const show = (stage: WaitStage) => render(<SupporterWait stage={stage} text={['Title', 'Line']} />);
/** Clicks the link, and says whether the browser follows it. */
function follows(): boolean {
  const link = screen.getByRole('link');
  const click = createEvent.click(link);
  fireEvent(link, click);
  return !click.defaultPrevented;
}

beforeEach(() => {
  vi.useFakeTimers();
  resetAllStores();
  sessionStorage.clear();
  openTab.mockReset();
  vi.stubGlobal('open', openTab);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('SupporterWait', () => {
  it.each([
    [PAY, 'Open the payment page again'],
    [{ ...PAY, blocked: true }, 'Open the payment page'],
    [SIGN_IN, 'Open the sign-in page again'],
    [{ ...SIGN_IN, blocked: true }, 'Open the sign-in page'],
  ] as const)('gives a way to the page, case %#', (stage, name) => {
    show(stage);
    expect(screen.getByRole('link', { name })).toHaveAttribute('href', stage.url);
  });

  it('leaves the payment page to the link, with no way back to this tab', () => {
    show(PAY);
    expect(screen.getByRole('link')).toHaveAttribute('rel', 'noopener noreferrer');
    expect(follows()).toBe(true);
    expect(openTab).not.toHaveBeenCalled();
  });

  it('opens the sign-in one time, as a tab that knows why it opened', () => {
    openTab.mockImplementation(() => {
      expect(returnKind()).toBe('signedIn');
      return window;
    });
    show(SIGN_IN);
    expect(follows()).toBe(false);
    expect(openTab).toHaveBeenCalledTimes(1);
    expect(returnKind()).toBeNull();
  });

  it('marks the tab of the link too when the browser blocks the other way', () => {
    openTab.mockReturnValue(null);
    show(SIGN_IN);
    expect(follows()).toBe(true);
    expect(sessionStorage).toHaveLength(1);
    vi.runAllTimers();
    expect(sessionStorage).toHaveLength(0);
  });

  it('goes back to the choices', () => {
    useCheckout.setState({ stage: PAY });
    show(PAY);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(useCheckout.getState().stage).toEqual({ at: 'choose', note: null });
  });

  it('has nothing left to press after the payment', () => {
    show({ ...PAY, paidAt: 1 });
    expect(screen.queryByRole('link')).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
  });
});
