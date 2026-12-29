import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { MockInstance } from 'vitest';
import { reloadWorkerScript } from '@/features/generation/bridge/workerScript';

describe('reloadWorkerScript', () => {
  let fetchSpy: MockInstance<typeof fetch>;

  beforeEach(() => {
    vi.useFakeTimers();
    fetchSpy = vi.spyOn(globalThis, 'fetch');
  });

  afterEach(() => {
    vi.useRealTimers();
    fetchSpy.mockRestore();
  });

  it('reads the whole answer, then drops its time limit', async () => {
    const response = new Response('script', { headers: { server: 'Vercel' } });
    fetchSpy.mockResolvedValue(response);
    const request = new AbortController();

    const answer = await reloadWorkerScript(request);

    expect(answer).toEqual({ status: 200, server: 'Vercel', mitigated: null });
    expect(response.bodyUsed).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
    expect(request.signal.aborted).toBe(false);
  });

  it('keeps the status when the body stops after 5 seconds', async () => {
    fetchSpy.mockImplementation(async (_url, options) => {
      const body = new ReadableStream({
        start: (controller) =>
          options?.signal?.addEventListener('abort', () => controller.error(new Error('aborted'))),
      });
      return new Response(body, { status: 403 });
    });
    const request = new AbortController();
    const answer = reloadWorkerScript(request);

    await vi.advanceTimersByTimeAsync(4_999);
    expect(request.signal.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);

    expect(request.signal.aborted).toBe(true);
    await expect(answer).resolves.toEqual({ status: 403, server: 'unknown', mitigated: null });
  });

  it('answers with status 0 when the request fails', async () => {
    fetchSpy.mockRejectedValue(new TypeError('Failed to fetch'));

    const answer = await reloadWorkerScript(new AbortController());

    expect(answer).toEqual({ status: 0, server: 'unknown', mitigated: null });
  });
});
