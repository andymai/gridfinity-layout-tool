import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { ok } from '@/core/result';
import { designId } from '@/core/types';
import { DEFAULT_BIN_PARAMS, DEFAULT_GENERATION_STATE } from '../constants/defaults';
import { THUMBNAIL_VERSION } from '../types';
import type { SavedDesign } from '../types';
import { regenerateThumbnail } from '../utils/thumbnailRegenerator';
import { loadDesign, updateDesignThumbnail } from '../storage/DesignerStorage';
import { useDesignerStore } from '../store';
import { PREEMPTED_BY_EDITOR } from '../utils/editorIdle';
import { loadRegistry } from '../store/customBinRegistry';
import { useThumbnailRegeneration } from './useThumbnailRegeneration';

vi.mock('../utils/thumbnailRegenerator', () => ({ regenerateThumbnail: vi.fn() }));
vi.mock('../storage/DesignerStorage', () => ({
  loadDesign: vi.fn(),
  updateDesignThumbnail: vi.fn(),
}));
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
    vi.mocked(loadDesign).mockImplementation((id) => Promise.resolve(ok({ ...listed, id })));
    vi.mocked(updateDesignThumbnail).mockImplementation((id, thumbnail) =>
      Promise.resolve(ok({ ...listed, id, thumbnail, thumbnailVersion: THUMBNAIL_VERSION }))
    );
  });

  it('draws a design again once the editor build that cancelled its picture ends', async () => {
    vi.mocked(regenerateThumbnail).mockImplementationOnce(() => {
      setEditor('generating');
      return Promise.resolve(PREEMPTED_BY_EDITOR);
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

  it('draws a design again when the editor build has ended before the hook looks', async () => {
    vi.mocked(regenerateThumbnail).mockResolvedValueOnce(PREEMPTED_BY_EDITOR);
    const onUpdated = vi.fn();
    const designs = [listed];
    renderHook(() => useThumbnailRegeneration(designs, onUpdated));
    await waitFor(() => {
      expect(onUpdated).toHaveBeenCalledWith('d1', 'data:image/webp;base64,FAKE');
    });
    expect(regenerateThumbnail).toHaveBeenCalledTimes(2);
  });

  it('gives up on a design that cannot be drawn, though the editor builds just then', async () => {
    vi.mocked(regenerateThumbnail).mockImplementationOnce(() => {
      setEditor('generating');
      setTimeout(() => setEditor('idle'), 0);
      return Promise.resolve(null);
    });
    const onUpdated = vi.fn();
    const designs = [listed, { ...listed, id: designId('d2') }];
    renderHook(() => useThumbnailRegeneration(designs, onUpdated));
    await waitFor(() => {
      expect(onUpdated).toHaveBeenCalledWith('d2', 'data:image/webp;base64,FAKE');
    });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(regenerateThumbnail).toHaveBeenCalledTimes(2);
    expect(onUpdated).toHaveBeenCalledTimes(1);
  });

  describe('a design saved again while its picture waits', () => {
    const params = { ...DEFAULT_BIN_PARAMS, width: 3 };
    const edited: SavedDesign = { ...listed, params, updatedAt: '2026-10-19T00:00:00.000Z' };
    const designs = [listed];

    it('draws the newer save when it tries again', async () => {
      vi.mocked(regenerateThumbnail).mockImplementationOnce(() => {
        vi.mocked(loadDesign).mockResolvedValue(ok(edited));
        return Promise.resolve(PREEMPTED_BY_EDITOR);
      });
      const onUpdated = vi.fn();
      renderHook(() => useThumbnailRegeneration(designs, onUpdated));

      await waitFor(() => expect(onUpdated).toHaveBeenCalled());
      expect(regenerateThumbnail).toHaveBeenLastCalledWith(params, expect.anything());
      expect(updateDesignThumbnail).toHaveBeenCalledExactlyOnceWith(
        'd1',
        'data:image/webp;base64,FAKE',
        params
      );
    });

    it('draws again when storage refuses the picture of the older params', async () => {
      vi.mocked(updateDesignThumbnail).mockImplementationOnce(() => {
        vi.mocked(loadDesign).mockResolvedValue(ok(edited));
        return Promise.resolve(ok(edited));
      });
      vi.mocked(regenerateThumbnail).mockResolvedValueOnce('data:image/webp;base64,OLDER');
      const onUpdated = vi.fn();
      renderHook(() => useThumbnailRegeneration(designs, onUpdated));

      await waitFor(() => expect(onUpdated).toHaveBeenCalled());
      expect(onUpdated).toHaveBeenCalledExactlyOnceWith('d1', 'data:image/webp;base64,FAKE');
      expect(regenerateThumbnail).toHaveBeenLastCalledWith(params, expect.anything());
    });

    it('shows the picture that the newer save brought', async () => {
      vi.mocked(regenerateThumbnail).mockImplementationOnce(() => {
        vi.mocked(loadDesign).mockResolvedValue(
          ok({ ...edited, thumbnail: 'captured', thumbnailVersion: THUMBNAIL_VERSION })
        );
        return Promise.resolve(PREEMPTED_BY_EDITOR);
      });
      const onUpdated = vi.fn();
      renderHook(() => useThumbnailRegeneration(designs, onUpdated));

      await waitFor(() => expect(onUpdated).toHaveBeenCalledWith('d1', 'captured'));
      expect(regenerateThumbnail).toHaveBeenCalledTimes(1);
      expect(updateDesignThumbnail).not.toHaveBeenCalled();
    });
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
