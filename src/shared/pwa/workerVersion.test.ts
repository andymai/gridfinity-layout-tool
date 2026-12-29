// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { runsThisVersion } from '@/shared/pwa/workerVersion';

function workerThatAnswers(version: string | null): ServiceWorker {
  const postMessage = (message: unknown, [port]: MessagePort[]): void => {
    expect(message).toEqual({ type: 'GET_VERSION' });
    if (version !== null) port.postMessage(version);
  };
  return { postMessage } as unknown as ServiceWorker;
}

describe('runsThisVersion', () => {
  beforeEach(() => {
    const script = document.createElement('script');
    script.type = 'module';
    script.setAttribute('src', '/assets/main-abc.js');
    document.head.append(script);
  });

  afterEach(() => {
    document.head.replaceChildren();
    vi.useRealTimers();
  });

  it.each([
    ['/assets/main-abc.js', true],
    ['/assets/main-def.js', false],
  ])('for a worker of the build with %s is %s', async (entry: string, isSame: boolean) => {
    expect(await runsThisVersion(workerThatAnswers(entry))).toBe(isSame);
  });

  it('is false for a worker that does not answer', async () => {
    vi.useFakeTimers();
    const result = runsThisVersion(workerThatAnswers(null));
    await vi.advanceTimersByTimeAsync(1000);
    expect(await result).toBe(false);
  });
});
