// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetAllStores } from '@/test/testUtils';
import type { CheckoutStage, Waiting } from '../../checkout';
import { useWaitText } from './useWaitText';

const PAY = { at: 'waiting', url: 'https://pay.test', blocked: false, paidAt: null } as const;
const CHOSEN = { days: 30, price: '$21' };
const text = (stage: CheckoutStage, goesOn: Waiting | null = null) =>
  renderHook(({ now }) => useWaitText(now, CHOSEN, goesOn), { initialProps: { now: stage } });

beforeEach(() => {
  resetAllStores();
  vi.useFakeTimers({ now: 1_000_000 });
});
afterEach(() => vi.useRealTimers());

describe('useWaitText', () => {
  it.each([{ at: 'choose', note: null }, { at: 'opening' }] as const)(
    'has none while the sheet does not wait, case %#',
    (stage) => expect(text(stage).result.current).toBeNull()
  );

  it('names what to pay for, also when the browser blocked the page', () => {
    expect(text(PAY).result.current?.[1]).toContain('30 days ($21)');
    const blocked = text({ ...PAY, blocked: true }).result.current;
    expect(blocked?.[0]).toBe('Your browser did not open the payment page.');
    expect(blocked?.[1]).toContain('30 days ($21)');
  });

  it.each([
    ['trace', 'your photo is traced', 'you start the trace yourself'],
    ['question', 'your question is answered', 'you ask again yourself'],
    [null, 'by itself|in a moment', 'Your Supporter time arrives by itself'],
  ] as const)('says what goes on when the payment arrives for %s', (goesOn, then, closed) => {
    const line = (stage: CheckoutStage) => text(stage, goesOn).result.current?.[1];
    for (const stage of [
      PAY,
      { ...PAY, blocked: true },
      { ...PAY, paidAt: Date.now() },
      { ...PAY, paidAt: Date.now() - 40_000 },
    ]) {
      expect(line(stage)).toMatch(new RegExp(then, 'i'));
    }
    // Nothing starts by itself after the maker closed the sheet, so the text must not promise it.
    const late = text({ ...PAY, paidAt: Date.now() - 40_000 }, goesOn);
    act(() => void vi.advanceTimersByTime(1));
    expect(late.result.current?.[1]).toContain(closed);
  });

  it('has its own words for a sign-in', () => {
    const stage = { at: 'signIn', url: '/api/auth/login/github' } as const;
    expect(text({ ...stage, blocked: false }).result.current?.[0]).toMatch(/is open in a new tab/);
    expect(text({ ...stage, blocked: true }).result.current?.[0]).toMatch(/did not open/);
  });

  it('counts the 30 seconds from the payment, and starts again for another one', () => {
    const { result, rerender } = text({ ...PAY, paidAt: Date.now() - 20_000 });
    expect(result.current?.[1]).toMatch(/follows in a moment/);
    act(() => void vi.advanceTimersByTime(10_000));
    expect(result.current?.[1]).toMatch(/longer than usual/);
    rerender({ now: { ...PAY, paidAt: Date.now() } });
    expect(result.current?.[1]).toMatch(/follows in a moment/);
  });
});
