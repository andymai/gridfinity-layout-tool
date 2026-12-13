import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { LocaleProvider } from '@/i18n';
import en from '@/i18n/locales/en';
import { useLayoutStore } from '@/core/store/layout';
import { useLibraryStore } from '@/core/store/library';
import { useSharedPreviewStore } from '@/core/store/sharedPreview';
import { createTestBin, createTestLayout, resetAllStores } from '@/test/testUtils';
import { SHARED_PREVIEW_ID } from '@/core/constants';
import { commandBus } from '@/core/cqrs';
import { layoutRevision } from '@/core/cqrs/changeSet';
import { createCqrsMutations } from '@/core/cqrs/integration/mutationsAdapter';
import { isOk } from '@/core/result';
import { readLayout } from '@/core/storage';
import type { Layout } from '@/core/types';
import type * as Posthog from '@/shared/analytics/posthog';
import { SharedLayoutBanner } from './SharedLayoutBanner';

const mocks = vi.hoisted(() => ({ trackPlanLinkSaved: vi.fn() }));

vi.unmock('@/i18n');
vi.mock('@/shared/analytics/posthog', async (importOriginal) => ({
  ...(await importOriginal<typeof Posthog>()),
  trackPlanLinkSaved: mocks.trackPlanLinkSaved,
}));

async function saveFrom(
  source?: 'plan',
  edit?: (layout: Layout) => void
): Promise<ReturnType<typeof useLayoutStore.getState>> {
  const layout = createTestLayout({ name: 'Desk drawer', bins: [createTestBin()] });
  useLayoutStore.setState({ layout, activeLayoutId: SHARED_PREVIEW_ID });
  useSharedPreviewStore
    .getState()
    .setSharedLayoutPreview(
      layout,
      layout.name,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      source
    );
  edit?.(layout);
  render(
    <LocaleProvider initialLocale="en">
      <SharedLayoutBanner />
    </LocaleProvider>
  );
  fireEvent.click(await screen.findByRole('button', { name: en['share.banner.saveToMyLayouts'] }));
  await waitFor(() => expect(useSharedPreviewStore.getState().sharedPreview).toBeNull());
  return useLayoutStore.getState();
}

describe('SharedLayoutBanner plan conversion', () => {
  beforeEach(() => {
    resetAllStores();
    useLibraryStore.setState({ isLoaded: true });
    mocks.trackPlanLinkSaved.mockReset();
  });

  it('counts a saved plan link once, with its bins', async () => {
    await saveFrom('plan');
    expect(mocks.trackPlanLinkSaved).toHaveBeenCalledExactlyOnceWith(1);
  });

  it('counts nothing for a share link', async () => {
    await saveFrom();
    expect(mocks.trackPlanLinkSaved).not.toHaveBeenCalled();
  });

  it('saves a plan with the change set that was applied to it, as a new layout', async () => {
    const applied = await saveFrom('plan', (layout) => {
      const result = createCqrsMutations(commandBus).applyChangeSet({
        v: 1,
        layoutId: SHARED_PREVIEW_ID,
        baseRev: layoutRevision(layout),
        summary: 'Add the long bin on the right',
        ops: [
          {
            op: 'addBin',
            ref: 'long',
            layer: { id: layout.layers[0].id },
            x: 3,
            y: 0,
            width: 1,
            depth: 3,
            height: 3,
            label: 'Long bin',
          },
        ],
      });
      expect(isOk(result)).toBe(true);
    });
    expect(applied.activeLayoutId).not.toBe(SHARED_PREVIEW_ID);
    expect(applied.layout.bins.find((bin) => bin.label === 'Long bin')).toMatchObject({ x: 3 });
    if (applied.activeLayoutId === null) throw new Error('no saved layout');
    const saved = await readLayout(applied.activeLayoutId);
    expect(isOk(saved) ? saved.value?.bins.map((bin) => bin.label) : []).toContain('Long bin');
  });
});
