import { afterEach, describe, expect, it, vi } from 'vitest';
import { runsThisVersion } from '@/shared/pwa/workerVersion';

function workerThatAnswers(version: string | null): ServiceWorker {
  const postMessage = (message: unknown, [port]: MessagePort[]): void => {
    expect(message).toEqual({ type: 'GET_VERSION' });
    if (version !== null) port.postMessage(version);
  };
  return { postMessage } as unknown as ServiceWorker;
}

describe('runsThisVersion', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it.each([
    [__GIT_SHA__, true],
    ['another-sha', false],
  ])('for a worker of version %s is %s', async (version: string, isSame: boolean) => {
    expect(await runsThisVersion(workerThatAnswers(version))).toBe(isSame);
  });

  it('is false for a worker that does not answer', async () => {
    vi.useFakeTimers();
    const result = runsThisVersion(workerThatAnswers(null));
    await vi.advanceTimersByTimeAsync(1000);
    expect(await result).toBe(false);
  });
});
