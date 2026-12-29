import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { err, ok } from '@/core/result';
import { useToastStore } from '@/core/store/toast';
import { resetAllStores } from '@/test/testUtils';
import { openDesignLink } from '../utils/openDesignLink';
import { useDesignLink } from './useDesignLink';

vi.mock('../utils/openDesignLink', () => ({
  openDesignLink: vi.fn(() => Promise.resolve(ok(undefined))),
}));

// The opener loads through a dynamic import, which takes more than a microtask.
const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 20));
const arrive = (address: string): void => {
  window.history.replaceState({}, '', address);
  window.dispatchEvent(new HashChangeEvent('hashchange'));
};
const isCurrent = (call: number): boolean => {
  const check = vi.mocked(openDesignLink).mock.calls[call][2];
  return check === undefined || check();
};

describe('useDesignLink', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetAllStores();
  });

  it('opens the design in the address one time', async () => {
    window.history.replaceState({}, '', '/designer#design=v1.abc');
    const { rerender } = renderHook(() => useDesignLink());
    rerender();
    await vi.waitFor(() => expect(openDesignLink).toHaveBeenCalled());
    await settle();
    expect(openDesignLink).toHaveBeenCalledTimes(1);
    expect(vi.mocked(openDesignLink).mock.calls[0][0]).toBe('v1.abc');
  });

  it('gives the opener the export format of the address, and null without one', async () => {
    window.history.replaceState({}, '', '/designer?export=3mf#design=v1.abc');
    renderHook(() => useDesignLink());
    await vi.waitFor(() => expect(openDesignLink).toHaveBeenCalledTimes(1));
    expect(vi.mocked(openDesignLink).mock.calls[0][3]).toBe('3mf');
    arrive('/designer?export=obj#design=v1.next');
    await vi.waitFor(() => expect(openDesignLink).toHaveBeenCalledTimes(2));
    expect(vi.mocked(openDesignLink).mock.calls[1][3]).toBeNull();
  });

  it('tells the opener if the link comes from a phone', async () => {
    window.history.replaceState({}, '', '/designer?from=phone#design=v1.abc');
    renderHook(() => useDesignLink());
    await vi.waitFor(() => expect(openDesignLink).toHaveBeenCalledTimes(1));
    expect(vi.mocked(openDesignLink).mock.calls[0][4]).toBe('phone');
    arrive('/designer#design=v1.next');
    await vi.waitFor(() => expect(openDesignLink).toHaveBeenCalledTimes(2));
    expect(vi.mocked(openDesignLink).mock.calls[1][4]).toBe('other');
  });

  it('does nothing for an address with no design', async () => {
    window.history.replaceState({}, '', '/designer?id=one#other');
    renderHook(() => useDesignLink());
    await settle();
    expect(openDesignLink).not.toHaveBeenCalled();
  });

  it('opens a link that arrives while the designer is open', async () => {
    window.history.replaceState({}, '', '/designer?id=one');
    renderHook(() => useDesignLink());
    arrive('/designer#design=v1.later');
    await vi.waitFor(() => expect(openDesignLink).toHaveBeenCalledTimes(1));
    expect(vi.mocked(openDesignLink).mock.calls[0][0]).toBe('v1.later');
  });

  it('tells a link that it is stale when the designer closes', async () => {
    window.history.replaceState({}, '', '/designer#design=v1.abc');
    const { unmount } = renderHook(() => useDesignLink());
    await vi.waitFor(() => expect(openDesignLink).toHaveBeenCalledTimes(1));
    expect(isCurrent(0)).toBe(true);
    unmount();
    expect(isCurrent(0)).toBe(false);
    arrive('/designer#design=v1.after');
    await settle();
    expect(openDesignLink).toHaveBeenCalledTimes(1);
  });

  it('tells an older link that it is stale when a newer one arrives', async () => {
    window.history.replaceState({}, '', '/designer#design=v1.first');
    renderHook(() => useDesignLink());
    arrive('/designer#design=v1.second');
    await vi.waitFor(() => expect(openDesignLink).toHaveBeenCalledTimes(2));
    expect(isCurrent(0)).toBe(false);
    expect(isCurrent(1)).toBe(true);
  });

  it('tells a link that it is stale when the hash moves to something else', async () => {
    window.history.replaceState({}, '', '/designer#design=v1.abc');
    renderHook(() => useDesignLink());
    await vi.waitFor(() => expect(openDesignLink).toHaveBeenCalledTimes(1));
    arrive('/designer?id=one#other');
    expect(isCurrent(0)).toBe(false);
  });

  it('keeps a failed open from an unhandled rejection', async () => {
    vi.mocked(openDesignLink).mockRejectedValueOnce(new Error('no chunk'));
    window.history.replaceState({}, '', '/designer#design=v1.abc');
    renderHook(() => useDesignLink());
    await vi.waitFor(() => expect(openDesignLink).toHaveBeenCalledTimes(1));
    await settle();
  });

  it('says so when the opener could not load the code for a tool set', async () => {
    const cause = new Error('no chunk');
    vi.mocked(openDesignLink).mockResolvedValueOnce(err({ kind: 'not-loaded', cause }));
    window.history.replaceState({}, '', '/designer#design=v2.abc');
    renderHook(() => useDesignLink());
    await vi.waitFor(() =>
      expect(useToastStore.getState().toasts.map((toast) => toast.message)).toEqual([
        'The link could not load. Open the link again.',
      ])
    );
  });
});
