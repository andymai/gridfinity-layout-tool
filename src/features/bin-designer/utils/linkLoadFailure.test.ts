// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useToastStore } from '@/core/store/toast';
import { useDesignerStore } from '@/features/bin-designer/store';
import type * as StaleRecovery from '@/shared/pwa/staleRecovery';
import { RELOAD_GRACE_MS, recoverStaleBundle } from '@/shared/pwa/staleRecovery';
import { resetAllStores } from '@/test/testUtils';
import {
  designerStartupEnded,
  designerStartupReset,
} from '@/features/bin-designer/utils/designerStartup';
import { handleLinkFailure } from '@/features/bin-designer/utils/linkLoadFailure';

vi.mock('@/shared/pwa/staleRecovery', async (importOriginal) => ({
  ...(await importOriginal<typeof StaleRecovery>()),
  recoverStaleBundle: vi.fn(),
}));

const missing = new TypeError('Importing a module script failed.');
const toasts = (): string[] => useToastStore.getState().toasts.map((toast) => toast.message);
const fail = (error: unknown, isCurrent = (): boolean => true): Promise<void> =>
  handleLinkFailure(error, {
    address: '/designer?share=one',
    message: () => 'no link',
    isCurrent,
  });

describe('handleLinkFailure', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    resetAllStores();
    useToastStore.setState({ toasts: [] });
    useDesignerStore.setState({ currentDesignId: 'open' });
    vi.mocked(recoverStaleBundle).mockReset().mockResolvedValue(true);
    window.history.replaceState({}, '', '/designer?id=open');
  });

  afterEach(() => {
    vi.useRealTimers();
    designerStartupReset();
    window.history.replaceState({}, '', '/');
  });

  it('says so when the reload was held back', async () => {
    const handled = fail(missing);
    await vi.advanceTimersByTimeAsync(RELOAD_GRACE_MS - 1);
    expect(window.location.search).toBe('?share=one');
    expect(toasts()).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    await handled;
    expect(toasts()).toEqual(['no link']);
  });

  it('puts the link back again after a startup load that outlasts the wait', async () => {
    useDesignerStore.setState({ currentDesignId: null });
    vi.mocked(recoverStaleBundle).mockResolvedValue(false);
    const handled = fail(missing);
    await vi.advanceTimersByTimeAsync(6000);
    await handled;
    expect(toasts()).toEqual(['no link']);
    designerStartupEnded();
    window.history.replaceState({}, '', '/designer?id=late');
    await vi.advanceTimersByTimeAsync(0);
    expect(window.location.search).toBe('?share=one');
  });

  it('only says so for an error that a new release does not correct', async () => {
    await fail(new Error('broken'));
    expect(recoverStaleBundle).not.toHaveBeenCalled();
    expect(window.location.search).toBe('?id=open');
    expect(toasts()).toEqual(['no link']);
  });

  it('leaves the address to a person who went on', async () => {
    const handled = fail(missing, () => false);
    await vi.advanceTimersByTimeAsync(0);
    await handled;
    expect(recoverStaleBundle).not.toHaveBeenCalled();
    expect(window.location.search).toBe('?id=open');
    expect(toasts()).toEqual([]);
  });
});
