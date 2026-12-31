import { afterEach, describe, expect, it, vi } from 'vitest';
import { painted } from './painted';

describe('painted', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('waits for the second frame', async () => {
    const frames: FrameRequestCallback[] = [];
    vi.stubGlobal('requestAnimationFrame', (run: FrameRequestCallback) => frames.push(run));
    let done = false;
    void painted().then(() => {
      done = true;
    });
    frames.shift()?.(0);
    await Promise.resolve();
    expect(done).toBe(false);
    frames.shift()?.(16);
    await Promise.resolve();
    expect(done).toBe(true);
  });

  it('ends without a frame, as in a hidden tab', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('requestAnimationFrame', () => 0);
    let done = false;
    void painted().then(() => {
      done = true;
    });
    await vi.advanceTimersByTimeAsync(200);
    expect(done).toBe(true);
  });
});
