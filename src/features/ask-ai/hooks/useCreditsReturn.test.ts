import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useToastStore } from '@/core/store/toast';
import { resetAllStores } from '@/test/testUtils';
import { useAskAiPrefs } from '../store/askAiPrefs';
import { refreshAskAiStatus, useAskAiStore } from '../store/askAiStore';
import type * as store from '../store/askAiStore';
import type { CreditsReturn } from '../store/creditsReturn';
import { useCreditsReturn } from './useCreditsReturn';

vi.mock('../store/askAiStore', async (original) => ({
  ...(await original<typeof store>()),
  refreshAskAiStatus: vi.fn(() => Promise.resolve()),
}));

const showOffer = vi.fn();
const left = (count: number) => ({ onSale: true, left: count, open: true });
const back = (creditsReturn: CreditsReturn, now: number) => {
  useAskAiStore.setState({ creditsReturn, credits: left(now) });
  return renderHook(() => useCreditsReturn(showOffer));
};
const toasts = (): string[] => useToastStore.getState().toasts.map(({ message }) => message);
const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

beforeEach(() => {
  resetAllStores();
  vi.useFakeTimers();
  showOffer.mockReset();
  vi.mocked(refreshAskAiStatus).mockClear();
  useToastStore.setState({ toasts: [] });
  useAskAiPrefs.setState({ picked: null, effort: null });
});
afterEach(() => {
  vi.useRealTimers();
  useAskAiStore.setState({ creditsReturn: null, credits: null });
});

describe('useCreditsReturn', () => {
  it('shows the offer again after the sign-in page, and nothing after a payment that did not go through', () => {
    back({ from: 'signIn', had: 0, deep: true }, 0);
    expect(showOffer).toHaveBeenCalledExactlyOnceWith(true);
    expect(useAskAiStore.getState().creditsReturn).toBeNull();
    back({ from: 'notBought', had: 0, deep: false }, 0);
    expect(showOffer).toHaveBeenCalledOnce();
    expect(toasts()).toEqual([]);
  });

  it('says that the credits are here, and puts the chat on Deep for a buyer who wanted it', () => {
    back({ from: 'bought', had: 1, deep: true }, 26);
    expect(toasts()).toEqual(['Your credits are ready. You have 26 credits.']);
    expect(useAskAiPrefs.getState()).toMatchObject({ picked: null, effort: { on: 'deep' } });
    expect(useAskAiStore.getState().creditsReturn).toBeNull();
  });

  it('picks Deep one time, so a later choice wins when late credits arrive', async () => {
    const { unmount } = back({ from: 'bought', had: 0, deep: true }, 0);
    expect(useAskAiPrefs.getState().effort).toMatchObject({ on: 'deep' });
    useAskAiPrefs.getState().pickEffort('quick');
    // The panel can close and open while the credits are on their way.
    unmount();
    renderHook(() => useCreditsReturn(showOffer));
    useAskAiStore.setState({ credits: left(25) });
    await wait(3000);
    expect(toasts()).toEqual(['Your credits are ready. You have 25 credits.']);
    expect(useAskAiPrefs.getState().effort).toMatchObject({ on: 'quick' });
  });

  it('picks Deep after the sign-in page when its first question is free', () => {
    useAskAiStore.setState({
      creditsReturn: { from: 'signIn', had: 0, deep: true },
      credits: { ...left(0), trial: 'now' },
    });
    renderHook(() => useCreditsReturn(showOffer));
    expect(useAskAiPrefs.getState().effort).toMatchObject({ on: 'deep' });
    expect(showOffer).toHaveBeenCalledExactlyOnceWith(true);
  });

  it('picks Deep after the sign-in page when the account has the credits for it', () => {
    back({ from: 'signIn', had: 0, deep: true }, 2);
    expect(useAskAiPrefs.getState().effort).toMatchObject({ on: 'deep' });
    useAskAiPrefs.setState({ effort: null });
    back({ from: 'signIn', had: 0, deep: false }, 2);
    back({ from: 'signIn', had: 0, deep: true }, 1);
    expect(useAskAiPrefs.getState().effort).toBeNull();
  });

  it('looks again until late credits are here, and one message takes the place of the other', async () => {
    back({ from: 'bought', had: 0, deep: false }, 0);
    expect(toasts()).toEqual(['Thanks! Your credits are on their way.']);
    await wait(3000);
    expect(refreshAskAiStatus).toHaveBeenCalledTimes(1);
    useAskAiStore.setState({ credits: left(25) });
    await wait(3000);
    expect(toasts()).toEqual(['Your credits are ready. You have 25 credits.']);
    await wait(60_000);
    expect(refreshAskAiStatus).toHaveBeenCalledTimes(2);
  });

  it('stops in the end, and when the panel closes', async () => {
    const { unmount } = back({ from: 'bought', had: 0, deep: false }, 0);
    await wait(3000);
    unmount();
    await wait(60_000);
    expect(refreshAskAiStatus).toHaveBeenCalledTimes(1);
    renderHook(() => useCreditsReturn(showOffer));
    await wait(10 * 60_000);
    expect(refreshAskAiStatus).toHaveBeenCalledTimes(41);
    expect(vi.getTimerCount()).toBe(0);
  });
});
