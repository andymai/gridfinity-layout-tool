import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, cleanup, render, waitFor } from '@testing-library/react';
import { createTestLayout, resetAllStores } from '@/test/testUtils';
import { useLibraryStore } from '@/core/store/library';
import { useSharedPreviewStore } from '@/core/store/sharedPreview';
import { useToastStore } from '@/core/store/toast';
import { clearSharedLayoutFromURL, getPlanLinkFromURL } from '@/core/storage';
import type { PlanImport } from '@/core/storage/planLinkImport';
import { importPlanLink } from '@/core/storage/planLinkImport';
import { recoverStaleBundle } from '@/shared/pwa/staleRecovery';

// The importer reads the URL once at module load, so the plan link must be in
// place before the module is imported. The decoder loads on demand.
vi.mock('@/core/storage', () => ({
  getSharedLayoutFromURL: vi.fn(() => null),
  getLayoutLinkFromURL: vi.fn(() => null),
  getPlanLinkFromURL: vi.fn(() => 'v9.abc'),
  clearSharedLayoutFromURL: vi.fn(),
  getCloudShareIdFromURL: vi.fn(() => null),
  clearCloudShareFromURL: vi.fn(),
  restoreSharedDesigns: vi.fn(),
}));

vi.mock('@/shared/pwa/staleRecovery', () => ({ recoverStaleBundle: vi.fn() }));

vi.mock('@/core/storage/planLinkImport', () => ({
  importPlanLink: vi.fn(async () => ({ layout: null, errors: [], problem: 'newer-version' })),
}));

vi.mock('@/i18n', () => ({
  useTranslation: () => (key: string, params?: Record<string, unknown>) =>
    params ? `${key}:${JSON.stringify(params)}` : key,
}));

const { SharedLayoutImporter } = await import('./SharedLayoutImporter');

describe('SharedLayoutImporter with a plan link from a newer app', () => {
  beforeEach(() => {
    resetAllStores();
    vi.clearAllMocks();
    useLibraryStore.setState({ isLoaded: true });
  });

  it('updates the app and keeps the link for the reload', async () => {
    vi.mocked(recoverStaleBundle).mockResolvedValue(true);
    render(<SharedLayoutImporter />);
    await waitFor(() =>
      expect(recoverStaleBundle).toHaveBeenCalledWith('plan_link_version', {
        offerRetry: true,
        isWanted: expect.any(Function),
      })
    );
    expect(clearSharedLayoutFromURL).not.toHaveBeenCalled();
    expect(useToastStore.getState().toasts).toEqual([]);
  });
});

describe('SharedLayoutImporter with a slow plan link', () => {
  const goTo = (address: string): void => window.history.replaceState(null, '', address);
  const announce = () =>
    act(async () => void window.dispatchEvent(new HashChangeEvent('hashchange')));
  const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 50))));
  const plan = (name: string): PlanImport => ({
    layout: createTestLayout({ name }),
    errors: [],
    unlinked: 0,
  });
  const openName = () => useSharedPreviewStore.getState().sharedPreview?.originalName;

  beforeEach(() => {
    resetAllStores();
    vi.clearAllMocks();
    useLibraryStore.setState({ isLoaded: true });
    vi.mocked(getPlanLinkFromURL).mockImplementation(() =>
      window.location.hash.startsWith('#plan=') ? window.location.hash.slice(6) : null
    );
    vi.mocked(clearSharedLayoutFromURL).mockImplementation(() => goTo('/'));
  });

  afterEach(() => {
    cleanup();
    goTo('/');
    vi.mocked(getPlanLinkFromURL).mockReset();
    vi.mocked(clearSharedLayoutFromURL).mockReset();
    vi.mocked(importPlanLink).mockReset();
  });

  async function openSlowPlan() {
    const slow = Promise.withResolvers<PlanImport>();
    vi.mocked(importPlanLink).mockImplementation(async (value) =>
      value === 'v1.slow' ? slow.promise : plan('Newer')
    );
    render(<SharedLayoutImporter />);
    goTo('/#plan=v1.slow');
    await announce();
    await waitFor(() => expect(importPlanLink).toHaveBeenCalledWith('v1.slow'));
    return slow;
  }

  it.each([
    ['opens', plan('Slow')],
    ['fails', { layout: null, errors: ['bad'], unlinked: 0 }],
  ])('opens a newer link in the address when the slow link %s first', async (_name, result) => {
    const slow = await openSlowPlan();
    goTo('/#plan=v1.newer');
    slow.resolve(result);
    await settle();
    expect(openName()).toBeUndefined();
    expect(window.location.hash).toBe('#plan=v1.newer');
    await announce();
    await waitFor(() => expect(openName()).toBe('Newer'));
    expect(useToastStore.getState().toasts).toEqual([]);
  });

  it.each(['/', '/designer#signin-google'])(
    'still opens the slow link when the address becomes %s, which holds no newer link',
    async (address) => {
      const slow = await openSlowPlan();
      goTo(address);
      slow.resolve(plan('Slow'));
      await waitFor(() => expect(openName()).toBe('Slow'));
    }
  );
});
