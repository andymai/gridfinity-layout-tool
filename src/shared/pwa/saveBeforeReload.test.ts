import { afterEach, describe, expect, it, vi } from 'vitest';
import { _resetSaversForTests, saveBeforeReload, saveEdits } from './saveBeforeReload';

afterEach(() => {
  _resetSaversForTests();
  vi.useRealTimers();
});

describe('saveEdits', () => {
  it('waits for every saver', async () => {
    const finish: (() => void)[] = [];
    for (let i = 0; i < 2; i++) {
      saveBeforeReload(() => new Promise<void>((resolve) => finish.push(resolve)));
    }
    let done = false;
    const saved = saveEdits().then(() => (done = true));

    finish[0]();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(done).toBe(false);

    finish[1]();
    await saved;
    expect(done).toBe(true);
  });

  it('runs the other savers when one fails', async () => {
    const last = vi.fn().mockResolvedValue(undefined);
    saveBeforeReload(() => {
      throw new Error('no storage');
    });
    saveBeforeReload(() => Promise.reject(new Error('disk full')));
    saveBeforeReload(last);

    await expect(saveEdits()).resolves.toBeUndefined();
    expect(last).toHaveBeenCalledOnce();
  });

  it('stops waiting for a save that hangs', async () => {
    vi.useFakeTimers();
    saveBeforeReload(() => new Promise(() => {}));
    let done = false;
    void saveEdits().then(() => (done = true));

    await vi.advanceTimersByTimeAsync(2_900);
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(200);
    expect(done).toBe(true);
  });

  it('leaves out a saver that was removed', async () => {
    const save = vi.fn().mockResolvedValue(undefined);
    saveBeforeReload(save)();
    await saveEdits();
    expect(save).not.toHaveBeenCalled();
  });
});
