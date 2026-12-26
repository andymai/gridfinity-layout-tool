import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { ok } from '@/core/result';
import { designId } from '@/core/types';
import { DEFAULT_BIN_PARAMS, DEFAULT_GENERATION_STATE } from '../constants/defaults';
import { THUMBNAIL_VERSION } from '../types';
import type { SavedDesign } from '../types';
import { regenerateThumbnail } from '../utils/thumbnailRegenerator';
import { updateDesignThumbnail } from '../storage/DesignerStorage';
import { useDesignerStore } from '../store';
import { loadRegistry } from '../store/customBinRegistry';
import { useThumbnailRegeneration } from './useThumbnailRegeneration';

vi.mock('../utils/thumbnailRegenerator', () => ({ regenerateThumbnail: vi.fn() }));
vi.mock('../storage/DesignerStorage', () => ({ updateDesignThumbnail: vi.fn() }));
vi.mock('./useDesignThumbnail', () => ({ updateThumbnailCache: vi.fn() }));

const listed: SavedDesign = {
  id: designId('d1'),
  name: 'Pens',
  params: { ...DEFAULT_BIN_PARAMS },
  thumbnail: null,
  exportFileNameConfig: null,
  createdAt: '2026-10-18T00:00:00.000Z',
  updatedAt: '2026-10-18T00:00:00.000Z',
};

const setEditor = (status: 'idle' | 'generating'): void =>
  useDesignerStore.setState({ generation: { ...DEFAULT_GENERATION_STATE, status } });

describe('useThumbnailRegeneration', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    setEditor('idle');
    vi.mocked(regenerateThumbnail).mockReset();
    vi.mocked(regenerateThumbnail).mockResolvedValue('data:image/webp;base64,FAKE');
    vi.mocked(updateDesignThumbnail).mockResolvedValue(ok(listed));
  });

  it('draws a design again once the editor build that cancelled its picture ends', async () => {
    vi.mocked(regenerateThumbnail).mockImplementationOnce(() => {
      setEditor('generating');
      return Promise.resolve(null);
    });
    const onUpdated = vi.fn();
    renderHook(() => useThumbnailRegeneration([listed], onUpdated));
    await waitFor(() => expect(regenerateThumbnail).toHaveBeenCalledTimes(1));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(regenerateThumbnail).toHaveBeenCalledTimes(1);

    setEditor('idle');
    await waitFor(() => {
      expect(onUpdated).toHaveBeenCalledWith('d1', 'data:image/webp;base64,FAKE');
    });
    expect(regenerateThumbnail).toHaveBeenCalledTimes(2);
  });

  it('goes on to the next design after a picture that fails with the editor idle', async () => {
    vi.mocked(regenerateThumbnail).mockResolvedValueOnce(null);
    const onUpdated = vi.fn();
    const next = { ...listed, id: designId('d2') };
    const designs = [listed, next];
    renderHook(() => useThumbnailRegeneration(designs, onUpdated));
    await waitFor(() => {
      expect(onUpdated).toHaveBeenCalledWith('d2', 'data:image/webp;base64,FAKE');
    });
    expect(regenerateThumbnail).toHaveBeenCalledTimes(2);
  });

  // A save or sync pull can land while the thumbnail renders; the write keeps
  // its params, so the registry must too.
  it('registers the design the thumbnail write returns, not the params listed before it', async () => {
    const slant = { angleDeg: 40, side: 'back' as const, endSupport: true };
    vi.mocked(updateDesignThumbnail).mockResolvedValue(
      ok({
        ...listed,
        params: { ...DEFAULT_BIN_PARAMS, width: 3, slant },
        thumbnail: 'data:image/webp;base64,FAKE',
        thumbnailVersion: THUMBNAIL_VERSION,
        updatedAt: '2026-10-19T00:00:00.000Z',
      })
    );
    const onUpdated = vi.fn();

    renderHook(() => useThumbnailRegeneration([listed], onUpdated));

    await waitFor(() => {
      expect(onUpdated).toHaveBeenCalledWith('d1', 'data:image/webp;base64,FAKE');
    });
    expect(loadRegistry()).toMatchObject([{ id: 'd1', width: 3, slant: { config: slant } }]);
  });
});
