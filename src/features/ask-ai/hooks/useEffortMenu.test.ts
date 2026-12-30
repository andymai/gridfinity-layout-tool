import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import type { Exchange } from '@/agent/client/session';
import { resetAllStores } from '@/test/testUtils';
import { refreshAskAiStatus, useAskAiStore } from '../store/askAiStore';
import type * as store from '../store/askAiStore';
import type { CreditStatus } from '../store/askAiStore';
import type { EffortNow } from './useEffort';
import { useEffortMenu } from './useEffortMenu';

vi.mock('../store/askAiStore', async (original) => ({
  ...(await original<typeof store>()),
  refreshAskAiStatus: vi.fn(() => Promise.resolve()),
}));

const credits: CreditStatus = { onSale: true, left: 0, open: true };
const effort = (of: CreditStatus | null): EffortNow => ({
  on: 'quick',
  wanted: 'quick',
  price: 0,
  usedUp: { quick: false, standard: false, deep: true },
  standardFree: true,
  standardADay: 15,
  credits: of,
});

describe('useEffortMenu', () => {
  beforeEach(() => {
    resetAllStores();
    vi.mocked(refreshAskAiStatus).mockClear();
    useAskAiStore.setState({ credits, creditsReturn: null });
  });

  it('opens and closes, and reads the balance each time it opens', () => {
    const { result } = renderHook(() => useEffortMenu(effort(credits), undefined));
    expect(result.current.openAt).toBeNull();
    act(() => result.current.onOpenAt('offer'));
    expect(result.current.openAt).toBe('offer');
    expect(refreshAskAiStatus).toHaveBeenCalledTimes(1);
    act(() => result.current.onOpenAt(null));
    expect(result.current.openAt).toBeNull();
    expect(refreshAskAiStatus).toHaveBeenCalledTimes(1);
  });

  it('reads no balance for a reader whom credits do not concern', () => {
    const { result } = renderHook(() => useEffortMenu(effort(null), undefined));
    act(() => result.current.onOpenAt('choice'));
    expect(result.current.openAt).toBe('choice');
    expect(refreshAskAiStatus).not.toHaveBeenCalled();
  });

  it.each([
    [true, 'deep'],
    [false, 'offer'],
  ] as const)('opens where the reader left for the sign-in page (Deep: %s)', (deep, at) => {
    useAskAiStore.setState({ creditsReturn: { from: 'signIn', had: 0, deep } });
    const { result } = renderHook(() => useEffortMenu(effort(credits), undefined));
    expect(result.current.openAt).toBe(at);
  });

  it('reads the balance after a paid question', () => {
    const paid = { id: 1, status: 'done', notice: null, asked: { level: 'deep', credits: 2 } };
    renderHook(() => useEffortMenu(effort(credits), paid as unknown as Exchange));
    expect(refreshAskAiStatus).toHaveBeenCalledTimes(1);
  });
});
