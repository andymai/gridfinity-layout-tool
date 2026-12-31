// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useToastStore } from '@/core/store/toast';
import { useSessionStore } from '@/core/sync/session/useSession';
import { resetAllStores } from '@/test/testUtils';
import { claimKofiThanks, useKofiThanks } from './kofiThanks';
import { forgetSupporter, noteSupporter } from './supporterStore';

const DAY = 24 * 60 * 60 * 1000;
const NOW = new Date(2027, 0, 10, 12).getTime();
const UNTIL = new Date(2027, 1, 9, 12).toISOString();
const landed = (daysAgo: number): string => new Date(NOW - daysAgo * DAY).toISOString();
const user = (userId: string) => ({ userId, provider: 'google' as const, email: `${userId}@x.y` });
const said = (): string[] => useToastStore.getState().toasts.map((toast) => toast.message);
const note = (supporter: Record<string, unknown> | null): void =>
  act(() => noteSupporter({ supporter }, 'questions'));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: NOW });
  localStorage.clear();
  resetAllStores();
  forgetSupporter();
  useSessionStore.setState({ status: 'authenticated', user: user('a') });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('useKofiThanks', () => {
  it('thanks one time for a gift that landed, with the end of the time', () => {
    const { rerender } = renderHook(() => useKofiThanks());
    expect(said()).toEqual([]);
    note({ until: UNTIL, kofiAt: landed(1) });
    expect(said()).toEqual([
      'Thank you for your gift on Ko-fi! You are a Supporter until Feb\u00A09,\u00A02027.',
    ]);
    note({ until: UNTIL, kofiAt: landed(1) });
    rerender();
    expect(said()).toHaveLength(1);
  });

  it('thanks a member with no end date', () => {
    renderHook(() => useKofiThanks());
    note({ until: UNTIL, member: true, kofiAt: landed(0) });
    expect(said()).toEqual([
      'Thank you for your Ko-fi membership! You are a Supporter while it runs.',
    ]);
  });

  it('thanks for a gift that gave no days, with no date', () => {
    renderHook(() => useKofiThanks());
    note({ until: UNTIL, noEnd: true, kofiAt: landed(0) });
    expect(said()).toEqual(['Thank you for your gift on Ko-fi! It added AI to your account.']);
  });

  it('thanks from the time that the session names, with no answer of Ask AI', () => {
    renderHook(() => useKofiThanks());
    act(() =>
      useSessionStore.setState({
        status: 'authenticated',
        user: { ...user('a'), supporter: { until: UNTIL, kofiAt: landed(1) } },
      })
    );
    expect(said()).toEqual([
      'Thank you for your gift on Ko-fi! You are a Supporter until Feb\u00A09,\u00A02027.',
    ]);
  });

  it('says nothing again after a reload, and thanks again for a newer gift', () => {
    const first = renderHook(() => useKofiThanks());
    note({ until: UNTIL, kofiAt: landed(3) });
    first.unmount();
    act(() => useToastStore.setState({ toasts: [] }));
    forgetSupporter();
    renderHook(() => useKofiThanks());
    note({ until: UNTIL, kofiAt: landed(3) });
    expect(said()).toEqual([]);
    note({ until: UNTIL, kofiAt: landed(0) });
    expect(said()).toHaveLength(1);
  });

  it('waits for the session to name the account', () => {
    useSessionStore.setState({ status: 'unknown', user: null });
    renderHook(() => useKofiThanks());
    note({ until: UNTIL, kofiAt: landed(1) });
    expect(said()).toEqual([]);
    act(() => useSessionStore.setState({ status: 'authenticated', user: user('a') }));
    expect(said()).toHaveLength(1);
  });

  it.each([
    ['no gift landed', { until: UNTIL }],
    ['the gift landed long ago', { until: UNTIL, kofiAt: landed(15) }],
    ['the time is over', { until: landed(1), kofiAt: landed(2) }],
    ['the account is no Supporter', null],
  ])('says nothing when %s', (_name, supporter) => {
    renderHook(() => useKofiThanks());
    note(supporter);
    expect(said()).toEqual([]);
  });
});

describe('claimKofiThanks', () => {
  const at = NOW - DAY;

  it('takes each gift one time for an account', () => {
    expect(claimKofiThanks('a', at, NOW)).toBe(true);
    expect(claimKofiThanks('a', at, NOW)).toBe(false);
    expect(claimKofiThanks('a', at - DAY, NOW)).toBe(false);
    expect(claimKofiThanks('a', at + 1, NOW)).toBe(true);
  });

  it('keeps the gifts of two accounts apart, also when the first comes back', () => {
    expect(claimKofiThanks('a', at, NOW)).toBe(true);
    expect(claimKofiThanks('b', at - DAY, NOW)).toBe(true);
    expect(claimKofiThanks('a', at, NOW)).toBe(false);
    expect(claimKofiThanks('b', at - DAY, NOW)).toBe(false);
  });

  it('keeps the mark of an account when a tab of another account writes at the same moment', () => {
    // The other tab read the storage before this claim and writes its own mark after it.
    const before: Record<string, string> = {};
    for (let n = 0; n < localStorage.length; n++) {
      const key = localStorage.key(n) ?? '';
      before[key] = localStorage.getItem(key) ?? '';
    }
    expect(claimKofiThanks('a', at, NOW)).toBe(true);
    for (const [key, value] of Object.entries(before)) localStorage.setItem(key, value);
    expect(claimKofiThanks('b', at, NOW)).toBe(true);
    expect(claimKofiThanks('a', at, NOW)).toBe(false);
    expect(claimKofiThanks('b', at, NOW)).toBe(false);
  });

  it('marks an old gift without thanks, so it never shows later', () => {
    expect(claimKofiThanks('a', NOW - 15 * DAY, NOW)).toBe(false);
    expect(localStorage.length).toBe(1);
  });

  it('gives no thanks when the mark cannot be kept, or each page load would thank again', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('full');
    });
    expect(claimKofiThanks('a', at, NOW)).toBe(false);
  });

  it('reads a damaged mark as none', () => {
    localStorage.setItem('gridfinity-kofi-thanks-v1', '{broken');
    expect(claimKofiThanks('a', at, NOW)).toBe(true);
    localStorage.setItem('gridfinity-kofi-thanks-v1', '"text"');
    expect(claimKofiThanks('a', at + 1, NOW)).toBe(true);
  });
});
