/**
 * When the startup pass loads the drawing code. What the code then draws is in
 * `useBackgroundThumbnailRegen.test.ts`. A test here must not import the batch
 * before the hook does, because the first load is what it measures.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { ok } from '@/core/result';
import { designId } from '@/core/types';
import { useSessionStore } from '@/core/sync/session/useSession';
import { trackEvent } from '@/shared/analytics/posthog';
import { bridgeManager } from '@/shared/generation/bridge';
import { resetAllStores } from '@/test/testUtils';
import { DEFAULT_BIN_PARAMS } from '../constants/defaults';
import { listDesigns, loadDesign, updateDesignThumbnail } from '../storage/DesignerStorage';
import { loadRegistry, registerDesign } from '../store/customBinRegistry';
import type { SavedDesign } from '../types';
import { THUMBNAIL_VERSION } from '../types';
import type * as ThumbnailBatch from './thumbnailBatch';
import { __resetForTests, useBackgroundThumbnailRegen } from './useBackgroundThumbnailRegen';

const batchFile = vi.hoisted(() => ({
  requests: 0,
  missing: false,
  arrives: Promise.resolve(),
}));

vi.mock('./thumbnailBatch', async (importOriginal) => {
  batchFile.requests += 1;
  if (batchFile.missing) throw new Error('Failed to fetch dynamically imported module');
  await batchFile.arrives;
  return importOriginal<typeof ThumbnailBatch>();
});
vi.mock('../utils/thumbnailRegenerator', () => ({
  regenerateThumbnail: vi.fn().mockResolvedValue('data:image/webp;base64,NEW'),
}));
vi.mock('../storage/DesignerStorage', () => ({
  listDesigns: vi.fn(),
  loadDesign: vi.fn(),
  updateDesignThumbnail: vi.fn(),
}));
vi.mock('@/shared/generation/bridge', async () => ({
  ...(await vi.importActual('@/features/generation/bridge/generationTimeout')),
  bridgeManager: { acquire: vi.fn().mockResolvedValue({}), release: vi.fn() },
}));
vi.mock('@/shared/analytics/posthog', () => ({ trackEvent: vi.fn() }));

const drawn: SavedDesign = {
  id: designId('drawn'),
  name: 'Tray',
  params: { ...DEFAULT_BIN_PARAMS, width: 3 },
  thumbnail: 'data:image/webp;base64,CURRENT',
  thumbnailVersion: THUMBNAIL_VERSION,
  exportFileNameConfig: null,
  createdAt: '2026-05-19T00:00:00.000Z',
  updatedAt: '2026-05-19T00:00:00.000Z',
};
const stale: SavedDesign = {
  ...drawn,
  id: designId('stale'),
  thumbnail: null,
  thumbnailVersion: undefined,
};

function store(...designs: SavedDesign[]): void {
  vi.mocked(listDesigns).mockResolvedValue(ok(designs));
}

describe('loading the thumbnail batch', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetAllStores();
    localStorage.clear();
    __resetForTests();
    batchFile.missing = false;
    useSessionStore.setState({ status: 'anonymous', user: null });
    vi.mocked(loadDesign).mockResolvedValue(ok(stale));
    vi.mocked(updateDesignThumbnail).mockResolvedValue(
      ok({
        ...stale,
        thumbnail: 'data:image/webp;base64,NEW',
        thumbnailVersion: THUMBNAIL_VERSION,
      })
    );
  });

  it('waits for the first design that needs a picture', async () => {
    registerDesign({ ...drawn, params: DEFAULT_BIN_PARAMS });
    store(drawn);
    const { unmount } = renderHook(() => useBackgroundThumbnailRegen());
    await waitFor(() => expect(loadRegistry()[0]).toMatchObject({ id: 'drawn', width: 3 }));
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(batchFile.requests).toBe(0);
    unmount();

    __resetForTests();
    batchFile.missing = true;
    store(drawn, stale);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const failed = renderHook(() => useBackgroundThumbnailRegen());
    await waitFor(() => expect(warn).toHaveBeenCalled());
    expect(batchFile.requests).toBe(1);
    expect(JSON.stringify(warn.mock.calls[0])).toContain('Thumbnail pass stopped');
    expect(updateDesignThumbnail).not.toHaveBeenCalled();
    expect(trackEvent).not.toHaveBeenCalled();
    warn.mockRestore();
    failed.unmount();

    __resetForTests();
    batchFile.missing = false;
    let arrive = (): void => undefined;
    batchFile.arrives = new Promise((resolve) => (arrive = resolve));
    const { rerender } = renderHook(({ enabled }) => useBackgroundThumbnailRegen(enabled), {
      initialProps: { enabled: true },
    });
    await waitFor(() => expect(batchFile.requests).toBe(2));
    rerender({ enabled: false });
    arrive();
    await import('./thumbnailBatch');
    await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
    expect(bridgeManager.acquire).not.toHaveBeenCalled();

    rerender({ enabled: true });
    await waitFor(() =>
      expect(updateDesignThumbnail).toHaveBeenCalledExactlyOnceWith(
        'stale',
        'data:image/webp;base64,NEW',
        stale.params
      )
    );
    await waitFor(() =>
      expect(trackEvent).toHaveBeenCalledWith(
        'bin_designer_bg_thumbnail_regen',
        expect.objectContaining({ designs_total: 1, designs_regenerated: 1, designs_failed: 0 })
      )
    );
  });
});
