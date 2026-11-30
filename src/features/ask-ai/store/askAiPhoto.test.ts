import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readyPhoto } from '../utils/askAiPhoto';
import { useAskAiPhoto } from './askAiPhoto';

vi.mock('../utils/askAiPhoto', () => ({ readyPhoto: vi.fn() }));

const photo = { data: '/9j/', width: 640, height: 480 };
const file = new Blob(['x'], { type: 'image/jpeg' });

beforeEach(() => useAskAiPhoto.getState().remove());

describe('useAskAiPhoto', () => {
  it('holds one photo for the next question, and a later pick takes its place', async () => {
    vi.mocked(readyPhoto).mockResolvedValueOnce(photo);
    const attaching = useAskAiPhoto.getState().attach(file);
    expect(useAskAiPhoto.getState()).toMatchObject({ preparing: true, photo: null });
    await attaching;
    expect(useAskAiPhoto.getState()).toMatchObject({ preparing: false, photo, problem: null });
    vi.mocked(readyPhoto).mockResolvedValueOnce('tooLarge');
    await useAskAiPhoto.getState().attach(file);
    expect(useAskAiPhoto.getState()).toMatchObject({ photo, problem: 'tooLarge' });
    vi.mocked(readyPhoto).mockRejectedValueOnce(new Error('decoder'));
    await useAskAiPhoto.getState().attach(file);
    expect(useAskAiPhoto.getState()).toMatchObject({ preparing: false, problem: 'unreadable' });
  });

  it('drops a photo that finishes after the reader removed it or picked another', async () => {
    let finish: (value: typeof photo) => void = () => undefined;
    vi.mocked(readyPhoto).mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
    const first = useAskAiPhoto.getState().attach(file);
    useAskAiPhoto.getState().remove();
    finish(photo);
    await first;
    expect(useAskAiPhoto.getState()).toMatchObject({ photo: null, preparing: false });
    const second = { ...photo, width: 320 };
    vi.mocked(readyPhoto).mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
    const slow = useAskAiPhoto.getState().attach(file);
    vi.mocked(readyPhoto).mockResolvedValueOnce(second);
    await useAskAiPhoto.getState().attach(file);
    finish(photo);
    await slow;
    expect(useAskAiPhoto.getState().photo).toEqual(second);
  });
});
