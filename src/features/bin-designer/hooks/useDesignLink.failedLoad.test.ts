// @vitest-environment jsdom
import { cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useToastStore } from '@/core/store/toast';
import { useShareLoading } from '@/features/bin-designer/components/DesignerPage/useShareLoading';
import { settleDesignSaves } from '@/features/bin-designer/hooks/designSaveGate';
import * as DesignerStorage from '@/features/bin-designer/storage/DesignerStorage';
import { useDesignerStore } from '@/features/bin-designer/store';
import { useDesignerInit } from '@/features/bin-designer/hooks/useDesignerInit';
import { useDesignerUrlSync } from '@/features/bin-designer/hooks/useDesignerUrlSync';
import { useDesignLink } from '@/features/bin-designer/hooks/useDesignLink';
import type * as StaleRecovery from '@/shared/pwa/staleRecovery';
import { recoverStaleBundle } from '@/shared/pwa/staleRecovery';
import { resetAllStores } from '@/test/testUtils';

vi.mock('@/i18n', async () => await import('@/test/mocks/i18nEcho'));
vi.mock('@/shared/pwa/staleRecovery', async (importOriginal) => ({
  ...(await importOriginal<typeof StaleRecovery>()),
  recoverStaleBundle: vi.fn(),
}));
vi.mock('@/features/bin-designer/utils/openDesignLink', () => {
  const missing = (): never => {
    throw new TypeError('Failed to fetch dynamically imported module: /assets/openDesignLink-a.js');
  };
  return {
    get openDesignLink() {
      return missing();
    },
    get openSharedDesign() {
      return missing();
    },
  };
});

const address = (): string =>
  window.location.pathname + window.location.search + window.location.hash;
const toasts = (): string[] => useToastStore.getState().toasts.map((toast) => toast.message);

const openDesigner = () =>
  renderHook(() => {
    useDesignerInit();
    useDesignLink();
    useDesignerUrlSync();
    return useShareLoading();
  });

describe('a link whose code does not load', () => {
  beforeEach(async () => {
    resetAllStores();
    useDesignerStore.setState(useDesignerStore.getInitialState());
    useToastStore.setState({ toasts: [] });
    localStorage.clear();
    await DesignerStorage.clearDesigns();
    vi.mocked(recoverStaleBundle).mockReset();
  });

  afterEach(async () => {
    cleanup();
    await settleDesignSaves();
    vi.restoreAllMocks();
    window.history.replaceState({}, '', '/');
  });

  it.each([
    ['design link', '/designer?export=3mf#design=v1.abc'],
    ['share', '/designer?share=abc123'],
  ])('loads the new release with the %s in the address', async (_name, link) => {
    window.history.replaceState({}, '', link);
    let reloaded = '';
    vi.mocked(recoverStaleBundle).mockImplementation(() => {
      reloaded = address();
      return Promise.resolve(true);
    });
    openDesigner();
    await waitFor(() => expect(recoverStaleBundle).toHaveBeenCalledTimes(1));
    expect(reloaded).toBe(link);
    expect(toasts()).toEqual([]);
  });

  it.each([
    ['design link', '/designer#design=v1.abc', 'share.problem.not-loaded'],
    ['share', '/designer?share=abc123', 'binDesigner.toast.sharedDesignLoadFailed'],
  ])('keeps the %s and says so when no new release loads', async (_name, link, message) => {
    window.history.replaceState({}, '', link);
    vi.mocked(recoverStaleBundle).mockResolvedValue(false);
    const page = openDesigner();
    await waitFor(() => expect(toasts()).toEqual([message]));
    await waitFor(() => expect(page.result.current).toBe(false));
    expect(useDesignerStore.getState().currentDesignId).not.toBeNull();
    expect(address()).toBe(link);
  });

  it('waits for a slow startup load, which writes its design to the address', async () => {
    window.history.replaceState({}, '', '/designer#design=v1.abc');
    const load = DesignerStorage.initializeDesigner;
    let start = (): void => {};
    const gate = new Promise<void>((resolve) => (start = resolve));
    vi.spyOn(DesignerStorage, 'initializeDesigner').mockImplementation(() => gate.then(load));
    vi.mocked(recoverStaleBundle).mockResolvedValue(false);
    openDesigner();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(recoverStaleBundle).not.toHaveBeenCalled();
    start();
    await waitFor(() => expect(toasts()).toEqual(['share.problem.not-loaded']));
    expect(address()).toBe('/designer#design=v1.abc');
  });

  it('does nothing after the designer closed', async () => {
    window.history.replaceState({}, '', '/designer#design=v1.abc');
    const page = openDesigner();
    page.unmount();
    window.history.replaceState({}, '', '/');
    useDesignerStore.setState({ currentDesignId: 'open' });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(recoverStaleBundle).not.toHaveBeenCalled();
    expect(address()).toBe('/');
    expect(toasts()).toEqual([]);
  });
});
