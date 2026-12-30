import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import type { Exchange } from '@/agent/client/session';
import { refreshAskAiStatus, useAskAiStore } from '../store/askAiStore';
import type * as store from '../store/askAiStore';
import { useCreditsRefresh } from './useCredits';

vi.mock('../store/askAiStore', async (original) => ({
  ...(await original<typeof store>()),
  refreshAskAiStatus: vi.fn(() => Promise.resolve()),
}));

const credits = { onSale: true, left: 3, open: true };

beforeEach(() => {
  vi.mocked(refreshAskAiStatus).mockClear();
  useAskAiStore.setState({ credits, quick: null, resting: false });
});

describe('the balance', () => {
  const exchange = (extra: Partial<Exchange>): Exchange =>
    ({ id: 1, status: 'done', notice: null, ...extra }) as Exchange;
  const paid = { asked: { level: 'deep', credits: 2 } } as const;
  const show = (first?: Exchange) =>
    renderHook(({ last }: { last?: Exchange }) => useCreditsRefresh(last), {
      initialProps: { last: first },
    });

  it('is read again one time when a paid question ends', () => {
    const { rerender } = show(exchange({ ...paid, status: 'streaming' }));
    expect(refreshAskAiStatus).not.toHaveBeenCalled();
    rerender({ last: exchange(paid) });
    rerender({ last: exchange(paid) });
    expect(refreshAskAiStatus).toHaveBeenCalledTimes(1);
  });

  it('is read again after the free question on Deep, which the account has one time', () => {
    show(exchange({ asked: { level: 'deep' } }));
    expect(refreshAskAiStatus).toHaveBeenCalledTimes(1);
  });

  it('is read again after a refusal that credits can solve, and not after a free answer', () => {
    const { rerender } = show(exchange({}));
    expect(refreshAskAiStatus).not.toHaveBeenCalled();
    rerender({ last: exchange({ id: 2, notice: 'dailyLimit' }) });
    expect(refreshAskAiStatus).toHaveBeenCalledTimes(1);
  });

  it('is read again at the end of the answer that used the last free question', () => {
    const quick = { share: 50, open: true, standardADay: 15, quickADay: 50 };
    const left = (standard: number, onQuick: number) => ({
      quick: { ...quick, left: { standard, quick: onQuick, until: Date.now() + 60_000 } },
    });
    useAskAiStore.setState({ credits: null, ...left(1, 50) });
    const { rerender } = show(exchange({}));
    expect(refreshAskAiStatus).not.toHaveBeenCalled();
    rerender({ last: exchange({ id: 2, status: 'streaming' }) });
    act(() => useAskAiStore.setState(left(0, 50)));
    // The status may close the question field, and with it the way to stop this answer.
    expect(refreshAskAiStatus).not.toHaveBeenCalled();
    rerender({ last: exchange({ id: 2 }) });
    expect(refreshAskAiStatus).toHaveBeenCalledTimes(1);
    act(() => useAskAiStore.setState({ resting: true }));
    rerender({ last: exchange({ id: 3 }) });
    expect(refreshAskAiStatus).toHaveBeenCalledTimes(1);
    rerender({ last: exchange({ id: 4, status: 'streaming' }) });
    act(() => useAskAiStore.setState(left(0, 0)));
    rerender({ last: exchange({ id: 4 }) });
    expect(refreshAskAiStatus).toHaveBeenCalledTimes(2);
  });

  it('is read again after a failed answer, whose question can have come back', () => {
    const left = { standard: 2, quick: 50, until: Date.now() + 60_000 };
    useAskAiStore.setState({
      credits: null,
      quick: { share: 50, open: true, standardADay: 15, quickADay: 50, left },
    });
    const { rerender } = show(exchange({ status: 'error' }));
    expect(refreshAskAiStatus).toHaveBeenCalledTimes(1);
    rerender({ last: exchange({ id: 2, notice: 'resting' }) });
    expect(refreshAskAiStatus).toHaveBeenCalledTimes(2);
  });

  it('is not read for a reader whom credits do not concern', () => {
    useAskAiStore.setState({ credits: null });
    show(exchange({ notice: 'resting' }));
    expect(refreshAskAiStatus).not.toHaveBeenCalled();
  });
});
