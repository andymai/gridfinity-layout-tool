import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Exchange, NoticeCode } from '@/agent/client/sessionTypes';
import { noteSupporter } from '@/shared/supporter';
import type { SupportAsk } from '@/shared/supporter/useSupporterSheet';
import { resetAllStores } from '@/test/testUtils';
import { useAskAiStore } from '../store/askAiStore';
import { useSupport } from './useSupport';

const seen = vi.hoisted(() => ({
  open: vi.fn<(ask: SupportAsk) => void>(),
  refresh: vi.fn(() => Promise.resolve()),
  afterLimit: vi.fn(),
  exchanges: [] as unknown[],
}));
vi.mock('@/shared/supporter', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useSupporterSheet: () => ({ sheet: null, open: seen.open, label: 'Become a Supporter' }),
}));
vi.mock('../store/askAiStore', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  refreshAskAiStatus: seen.refresh,
}));
vi.mock('../utils/limitEvents', () => ({ noteAfterLimit: seen.afterLimit }));
vi.mock('../utils/askAiChat', () => ({ chatSnapshot: () => ({ exchanges: seen.exchanges }) }));

const exchange = (status: 'waiting' | 'error', notice: NoticeCode | null = null): Exchange =>
  ({ id: 7, question: 'How wide is it?', status, notice }) as Exchange;

function show(first?: Exchange) {
  const retry = vi.fn();
  const view = renderHook(({ last }) => useSupport('designer', last, retry, () => null), {
    initialProps: { last: first },
  });
  return { ...view, retry, next: (last: Exchange) => view.rerender({ last }) };
}

beforeEach(() => {
  resetAllStores();
  vi.clearAllMocks();
  seen.exchanges = [];
  useAskAiStore.setState({ allowanceRestsUntil: null });
  noteSupporter({ supporter: null, supporterOnSale: true }, 'questions');
});

describe('useSupport', () => {
  it('gives a way to Supporter time only while it would help', () => {
    const { result } = show();
    expect(result.current.support?.label).toBe('Become a Supporter');
    act(() => noteSupporter({ supporter: { until: '2999-01-01T00:00:00.000Z' } }, 'questions'));
    expect(result.current.support).toBeNull();
  });

  it('gives none and opens nothing while nothing is on sale', () => {
    noteSupporter({ supporter: null, supporterOnSale: false }, 'questions');
    const { result, next } = show(exchange('waiting'));
    next(exchange('error', 'dailyLimit'));
    expect(result.current.support).toBeNull();
    expect(seen.open).not.toHaveBeenCalled();
  });

  it.each([
    ['dailyLimit', 'question'],
    ['supportersOnly', 'deep'],
  ] as const)('opens by itself when the question on its way ends with %s', (notice, from) => {
    const { next } = show(exchange('waiting'));
    expect(seen.open).not.toHaveBeenCalled();
    next(exchange('error', notice));
    next(exchange('error', notice));
    expect(seen.open).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ from }));
    expect(seen.afterLimit).not.toHaveBeenCalled();
  });

  it.each(['allowanceUsed', 'resting', 'failed'] as const)('leaves %s to its notice', (notice) => {
    const { next } = show(exchange('waiting'));
    next(exchange('error', notice));
    expect(seen.open).not.toHaveBeenCalled();
  });

  it('opens nothing for a question that ended before the panel showed it', () => {
    show(exchange('error', 'dailyLimit'));
    expect(seen.open).not.toHaveBeenCalled();
  });

  it('asks the refused question again when the time arrives, after what the click was for', async () => {
    const refused = exchange('error', 'dailyLimit');
    seen.exchanges = [refused];
    const { result, retry } = show(refused);
    const then = vi.fn();
    act(() => result.current.support?.open('deep', then));
    expect(seen.afterLimit).toHaveBeenCalledExactlyOnceWith('supporter');
    expect(seen.open.mock.calls[0][0].waits).toBe('question');
    await act(async () => seen.open.mock.calls[0][0].onSupporter?.());
    expect(then).toHaveBeenCalledTimes(1);
    expect(seen.refresh).toHaveBeenCalledTimes(1);
    expect(retry).toHaveBeenCalledExactlyOnceWith(refused);
  });

  it('asks nothing again when no question waits for the time', async () => {
    seen.exchanges = [exchange('error', 'failed')];
    const { result, retry } = show();
    act(() => result.current.support?.open('question'));
    expect(seen.open.mock.calls[0][0].waits).toBeUndefined();
    await act(async () => seen.open.mock.calls[0][0].onSupporter?.());
    expect(retry).not.toHaveBeenCalled();
  });
});
