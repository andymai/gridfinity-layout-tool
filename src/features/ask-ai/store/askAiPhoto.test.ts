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

  it('lets a caller hear the photo before it shows, and only for the newest pick', async () => {
    vi.mocked(readyPhoto).mockResolvedValueOnce(photo);
    const ready = vi.fn(() => {
      expect(useAskAiPhoto.getState()).toMatchObject({ photo: null, preparing: true });
      return Promise.resolve(true);
    });
    await useAskAiPhoto.getState().attach(file, ready);
    expect(ready).toHaveBeenCalledWith(photo);
    expect(useAskAiPhoto.getState()).toMatchObject({ photo, preparing: false });

    useAskAiPhoto.getState().remove();
    let finish: (value: typeof photo) => void = () => undefined;
    vi.mocked(readyPhoto).mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
    const late = vi.fn(() => Promise.resolve(true));
    const slow = useAskAiPhoto.getState().attach(file, late);
    useAskAiPhoto.getState().remove();
    finish(photo);
    await slow;
    expect(late).not.toHaveBeenCalled();

    vi.mocked(readyPhoto).mockResolvedValueOnce('unreadable');
    await useAskAiPhoto.getState().attach(file, late);
    expect(late).not.toHaveBeenCalled();
  });

  it('shows no photo that the reader removed while the caller still worked on it', async () => {
    vi.mocked(readyPhoto).mockResolvedValueOnce(photo);
    const hold: { done?: (scaled: boolean) => void } = {};
    const working = useAskAiPhoto
      .getState()
      .attach(file, () => new Promise<boolean>((resolve) => (hold.done = resolve)));
    await vi.waitFor(() => expect(hold.done).toBeDefined());
    useAskAiPhoto.getState().remove();
    hold.done?.(true);
    await working;
    expect(useAskAiPhoto.getState()).toMatchObject({ photo: null, preparing: false });
  });

  it('shows the photo when the caller fails', async () => {
    vi.mocked(readyPhoto).mockResolvedValueOnce(photo);
    await useAskAiPhoto.getState().attach(file, () => Promise.reject(new Error('no chunk')));
    expect(useAskAiPhoto.getState()).toMatchObject({ photo, preparing: false, problem: null });
  });

  it('keeps the typed length with its photo, and drops it with the photo', async () => {
    vi.mocked(readyPhoto).mockResolvedValue(photo);
    await useAskAiPhoto.getState().attach(file);
    useAskAiPhoto.getState().setLength({ text: '15', unit: 'cm' });
    const taken = useAskAiPhoto.getState().take();
    expect(useAskAiPhoto.getState().length.text).toBe('');
    if (taken === null) throw new Error('nothing taken');
    useAskAiPhoto.getState().giveBack(taken);
    expect(useAskAiPhoto.getState()).toMatchObject({ photo, length: { text: '15', unit: 'cm' } });
    // Another photo shows other tools.
    await useAskAiPhoto.getState().attach(file);
    expect(useAskAiPhoto.getState().length.text).toBe('');
    useAskAiPhoto.getState().setLength({ text: '80', unit: 'mm' });
    useAskAiPhoto.getState().remove();
    expect(useAskAiPhoto.getState().length.text).toBe('');
  });

  it('has a scale only when the caller gave the photo one', async () => {
    vi.mocked(readyPhoto).mockResolvedValue(photo);
    const { attach } = useAskAiPhoto.getState();
    await attach(file, () => Promise.resolve(true));
    expect(useAskAiPhoto.getState().scaled).toBe(true);
    await attach(file);
    expect(useAskAiPhoto.getState().scaled).toBe(false);
    await attach(file, () => Promise.resolve(true));
    await attach(file, () => Promise.resolve(false));
    expect(useAskAiPhoto.getState().scaled).toBe(false);
    await attach(file, () => Promise.resolve(true));
    await attach(file, () => Promise.reject(new Error('no chunk')));
    expect(useAskAiPhoto.getState()).toMatchObject({ photo, scaled: false });
  });

  it('gives a taken photo back, unless the reader picked or removed one since', async () => {
    useAskAiPhoto.setState({ photo });
    const taken = useAskAiPhoto.getState().take();
    expect(taken?.photo).toEqual(photo);
    expect(useAskAiPhoto.getState().photo).toBeNull();
    if (taken === null) throw new Error('nothing taken');
    useAskAiPhoto.getState().giveBack(taken);
    expect(useAskAiPhoto.getState().photo).toEqual(photo);

    const again = useAskAiPhoto.getState().take();
    if (again === null) throw new Error('nothing taken');
    vi.mocked(readyPhoto).mockResolvedValueOnce({ ...photo, width: 320 });
    await useAskAiPhoto.getState().attach(file);
    useAskAiPhoto.getState().giveBack(again);
    expect(useAskAiPhoto.getState().photo?.width).toBe(320);
    expect(useAskAiPhoto.getState().take()).not.toBeNull();
    expect(useAskAiPhoto.getState().take()).toBeNull();
  });
});
