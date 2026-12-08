import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useLabsStore } from '@/core/store/labs';
import { resetAskAiAvailability, useAskAiStore } from '@/features/ask-ai/store/askAiStore';
import { resetAllStores } from '@/test/testUtils';
import { useAskAiSetting } from './useAskAiSetting';

const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  resetAllStores();
  resetAskAiAvailability();
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  resetAskAiAvailability();
  vi.unstubAllGlobals();
});

describe('useAskAiSetting', () => {
  it('asks the server for the door, and is true only with the door open and the Labs flag on', async () => {
    fetchMock.mockResolvedValue(Response.json({ enabled: true, resting: false }));
    const { result } = renderHook(() => useAskAiSetting());
    expect(result.current).toBe(false);
    await vi.waitFor(() => expect(useAskAiStore.getState().door).toBe(true));
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(result.current).toBe(false);
    act(() => void useLabsStore.getState().enableFeature('ask_ai'));
    expect(result.current).toBe(true);
    act(() => useAskAiStore.setState({ door: false }));
    expect(result.current).toBe(false);
  });
});
