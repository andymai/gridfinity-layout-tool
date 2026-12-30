import { StrictMode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import type { SceneTrace } from '@/shared/scanTrace';
import { useAskAiPhoto } from '../store/askAiPhoto';
import { useAskAiStore } from '../store/askAiStore';
import { readyPhoto } from '../utils/askAiPhoto';
import { keepScanTrace } from '../utils/photoTrace';
import { NO_PHOTO_LENGTH } from '../utils/photoLength';
import { useAttachedPhoto } from './useAttachedPhoto';

vi.mock(import('../utils/askAiPhoto'), async (original) => ({
  ...(await original()),
  readyPhoto: vi.fn(),
}));
vi.mock(import('../utils/photoTrace'), () => ({ keepScanTrace: vi.fn() }));

const scene: SceneTrace = { shapes: [], units: 'mm', card: null, grid: null, reference: null };
const scan = { file: new Blob(['scan'], { type: 'image/jpeg' }), scene, width: 1280, height: 960 };
const scanned = { data: '/9j/scan', width: 1280, height: 960 };
const picked = { data: '/9j/pick', width: 640, height: 480 };

type Ready = Awaited<ReturnType<typeof readyPhoto>>;
function slowPhoto(): (photo: Ready) => void {
  let land: (photo: Ready) => void = () => undefined;
  vi.mocked(readyPhoto).mockReturnValueOnce(new Promise<Ready>((resolve) => (land = resolve)));
  return land;
}

describe('useAttachedPhoto', () => {
  beforeEach(() => {
    useAskAiPhoto.getState().remove();
    useAskAiStore.setState({ scan: null });
    vi.mocked(readyPhoto).mockReset().mockResolvedValue(scanned);
    vi.mocked(keepScanTrace).mockReset().mockReturnValue(true);
  });

  it('takes a scan that waits as the field first shows, so its question never shows alone', () => {
    slowPhoto();
    useAskAiStore.setState({ scan });

    const { result } = renderHook(() => useAttachedPhoto());

    expect(result.current).toMatchObject({ photo: null, preparing: true, problem: null });
    expect(useAskAiStore.getState().scan).toBeNull();
    expect(readyPhoto).toHaveBeenCalledExactlyOnceWith(scan.file);
  });

  it('puts the photo of the scan in the field, with the trace of the scan kept for it', async () => {
    useAskAiStore.setState({ scan });
    const { result } = renderHook(() => useAttachedPhoto());

    await vi.waitFor(() => expect(result.current.photo).toBe(scanned));

    expect(result.current).toMatchObject({ preparing: false, scaled: true });
    expect(keepScanTrace).toHaveBeenCalledWith(scanned, scene, { width: 1280, height: 960 });
  });

  it('takes a scan that comes while the field shows', () => {
    slowPhoto();
    const { result } = renderHook(() => useAttachedPhoto());
    expect(result.current.preparing).toBe(false);

    act(() => useAskAiStore.setState({ scan }));

    expect(result.current.preparing).toBe(true);
    expect(useAskAiStore.getState().scan).toBeNull();
  });

  it('takes a scan one time where React runs each effect twice', () => {
    slowPhoto();
    useAskAiStore.setState({ scan });

    renderHook(() => useAttachedPhoto(), { wrapper: StrictMode });

    expect(readyPhoto).toHaveBeenCalledTimes(1);
  });

  it('lets a photo that the reader picks after the scan win', async () => {
    const land = slowPhoto();
    useAskAiStore.setState({ scan });
    const { result } = renderHook(() => useAttachedPhoto());

    vi.mocked(readyPhoto).mockResolvedValueOnce(picked);
    await act(() => useAskAiPhoto.getState().attach(new Blob(['pick'])));
    await act(async () => {
      land(scanned);
      await Promise.resolve();
    });

    expect(result.current).toEqual({
      photo: picked,
      preparing: false,
      length: NO_PHOTO_LENGTH,
      scaled: false,
      problem: null,
    });
    expect(keepScanTrace).not.toHaveBeenCalled();
  });
});
