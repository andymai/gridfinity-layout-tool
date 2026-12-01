import { afterEach, describe, expect, it, vi } from 'vitest';
import { timeoutSignal } from './timeoutSignal';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('timeoutSignal', () => {
  it('aborts after the time given, with a TimeoutError', async () => {
    // The native AbortSignal.timeout keeps its own timer, out of reach of fake timers.
    const signal = timeoutSignal(20);
    expect(signal.aborted).toBe(false);
    await new Promise((resolve) => setTimeout(resolve, 60));
    expect(signal.aborted).toBe(true);
    expect((signal.reason as DOMException).name).toBe('TimeoutError');
  });

  it('works in a browser without AbortSignal.timeout', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('AbortSignal', {});
    const signal = timeoutSignal(500);
    expect(signal.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(500);
    expect(signal.aborted).toBe(true);
    expect((signal.reason as DOMException).name).toBe('TimeoutError');
  });
});
