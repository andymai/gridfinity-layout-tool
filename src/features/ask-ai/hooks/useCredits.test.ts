import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import type { Exchange } from '@/agent/client/session';
import { useSessionStore } from '@/core/sync/session/useSession';
import { refreshAskAiStatus, useAskAiStore } from '../store/askAiStore';
import type * as store from '../store/askAiStore';
import { useCredits, useCreditsRefresh } from './useCredits';

vi.mock('../store/askAiStore', async (original) => ({
  ...(await original<typeof store>()),
  refreshAskAiStatus: vi.fn(() => Promise.resolve()),
}));

const credits = { onSale: true, left: 3, open: true };

beforeEach(() => {
  vi.mocked(refreshAskAiStatus).mockClear();
  useAskAiStore.setState({ credits });
  useSessionStore.setState({ status: 'authenticated' });
});

it('gives no credits of an account that signed out here', () => {
  const { result } = renderHook(() => useCredits());
  expect(result.current).toEqual(credits);
  act(() => useSessionStore.setState({ status: 'anonymous' }));
  expect(result.current).toEqual({ ...credits, left: 0 });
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

  it('is read again after a refusal that credits can solve, and not after a free answer', () => {
    const { rerender } = show(exchange({}));
    expect(refreshAskAiStatus).not.toHaveBeenCalled();
    rerender({ last: exchange({ id: 2, notice: 'dailyLimit' }) });
    expect(refreshAskAiStatus).toHaveBeenCalledTimes(1);
  });

  it('is not read for a reader whom credits do not concern', () => {
    useAskAiStore.setState({ credits: null });
    show(exchange({ notice: 'resting' }));
    expect(refreshAskAiStatus).not.toHaveBeenCalled();
  });
});
