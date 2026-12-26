import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SceneTrace } from '@/shared/scanTrace';
import { useAskAiPhoto } from '../store/askAiPhoto';
import { readyPhoto } from './askAiPhoto';
import { attachScan } from './attachScan';
import { keepScanTrace } from './photoTrace';

vi.mock(import('./askAiPhoto'), async (original) => ({
  ...(await original()),
  readyPhoto: vi.fn(),
}));
vi.mock(import('./photoTrace'), () => ({ keepScanTrace: vi.fn() }));

const scene: SceneTrace = { shapes: [], units: 'mm', card: null, grid: null, reference: null };
const file = new Blob(['scan'], { type: 'image/jpeg' });
const photo = { data: '/9j/', width: 1280, height: 960 };
const scan = { file, scene, width: 1280, height: 960 };

describe('attachScan', () => {
  beforeEach(() => {
    useAskAiPhoto.getState().remove();
    vi.mocked(readyPhoto).mockReset().mockResolvedValue(photo);
    vi.mocked(keepScanTrace).mockReset();
  });

  it('puts the photo of the scan in the composer, with the trace of the scan kept for it first', async () => {
    vi.mocked(keepScanTrace).mockImplementation(() => {
      expect(useAskAiPhoto.getState().photo).toBeNull();
      return true;
    });

    await attachScan(scan);

    expect(readyPhoto).toHaveBeenCalledWith(file);
    expect(keepScanTrace).toHaveBeenCalledWith(photo, scene, { width: 1280, height: 960 });
    expect(useAskAiPhoto.getState()).toMatchObject({ photo, scaled: true });
  });

  it('leaves the photo without a scale when the trace of the scan has none', async () => {
    vi.mocked(keepScanTrace).mockReturnValue(false);

    await attachScan({ ...scan, scene: { ...scene, units: 'px' } });

    expect(useAskAiPhoto.getState()).toMatchObject({ photo, scaled: false });
  });

  it('keeps no trace for a photo that cannot go', async () => {
    vi.mocked(readyPhoto).mockResolvedValue('tooLarge');

    await attachScan(scan);

    expect(keepScanTrace).not.toHaveBeenCalled();
    expect(useAskAiPhoto.getState()).toMatchObject({ photo: null, problem: 'tooLarge' });
  });

  it('still puts the photo in the composer when the trace cannot be kept', async () => {
    vi.mocked(keepScanTrace).mockImplementation(() => {
      throw new Error('no trace code');
    });

    await attachScan(scan);

    expect(useAskAiPhoto.getState()).toMatchObject({ photo, preparing: false, scaled: false });
  });
});
