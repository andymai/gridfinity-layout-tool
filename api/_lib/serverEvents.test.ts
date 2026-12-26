import { EventEmitter } from 'node:events';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  constructed: [] as { token: string; options: Record<string, unknown> }[],
  count: vi.fn(),
  histogram: vi.fn(),
  flush: vi.fn(() => Promise.resolve()),
  waitUntil: vi.fn(),
}));

vi.mock('posthog-node', () => ({
  PostHog: class {
    metrics = { count: mocks.count, histogram: mocks.histogram, flush: mocks.flush };
    constructor(token: string, options: Record<string, unknown>) {
      mocks.constructed.push({ token, options });
    }
  },
}));

vi.mock('@vercel/functions', () => ({ waitUntil: mocks.waitUntil }));

class FakeResponse extends EventEmitter {
  statusCode = 200;
  writableFinished = true;
}

interface FakeRequest {
  readonly method?: string;
}

async function load(env: { VERCEL_ENV?: string; VITE_PUBLIC_POSTHOG_KEY?: string }) {
  vi.stubEnv('VERCEL_ENV', env.VERCEL_ENV ?? '');
  vi.stubEnv('VITE_PUBLIC_POSTHOG_KEY', env.VITE_PUBLIC_POSTHOG_KEY ?? '');
  vi.resetModules();
  return import('./serverEvents');
}

const PRODUCTION = { VERCEL_ENV: 'production', VITE_PUBLIC_POSTHOG_KEY: 'phc_test' };

const done = (): Promise<string> => Promise.resolve('handled');

function registeredFlush(): Promise<unknown> {
  const promise: unknown = mocks.waitUntil.mock.calls[0]?.[0];
  expect(promise).toBeInstanceOf(Promise);
  return promise as Promise<unknown>;
}

function deferred(): { promise: Promise<void>; resolve: () => void } {
  let resolve: () => void = () => {};
  const promise = new Promise<void>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

beforeEach(() => {
  mocks.constructed.length = 0;
  mocks.count.mockReset();
  mocks.histogram.mockReset();
  mocks.flush.mockReset().mockImplementation(() => Promise.resolve());
  mocks.waitUntil.mockReset();
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('withRequestMetrics', () => {
  it('runs the handler and records nothing outside production', async () => {
    const { withRequestMetrics } = await load({
      VERCEL_ENV: 'preview',
      VITE_PUBLIC_POSTHOG_KEY: 'phc_test',
    });
    const res = new FakeResponse();
    const handled = await withRequestMetrics('mcp', done)({ method: 'POST' }, res);
    res.emit('close');

    expect(handled).toBe('handled');
    expect(mocks.constructed).toHaveLength(0);
    expect(mocks.waitUntil).not.toHaveBeenCalled();
    expect(mocks.count).not.toHaveBeenCalled();
  });

  it('records nothing without the project key', async () => {
    const { withRequestMetrics } = await load({ VERCEL_ENV: 'production' });
    const res = new FakeResponse();
    await withRequestMetrics('mcp', done)({ method: 'POST' }, res);
    res.emit('close');

    expect(mocks.constructed).toHaveLength(0);
    expect(mocks.waitUntil).not.toHaveBeenCalled();
  });

  it('names the service and registers the flush when the request starts', async () => {
    const { withRequestMetrics } = await load(PRODUCTION);
    const handler = deferred();
    void withRequestMetrics('mcp', () => handler.promise)({ method: 'POST' }, new FakeResponse());

    expect(mocks.constructed).toEqual([
      {
        token: 'phc_test',
        options: { host: 'https://us.i.posthog.com', metrics: { serviceName: 'gridfinity-api' } },
      },
    ]);
    expect(mocks.waitUntil).toHaveBeenCalledTimes(1);
    expect(mocks.count).not.toHaveBeenCalled();
    expect(mocks.flush).not.toHaveBeenCalled();
    handler.resolve();
  });

  it('counts the request, records its latency and flushes once it closes', async () => {
    const { withRequestMetrics } = await load(PRODUCTION);
    const res = new FakeResponse();
    await withRequestMetrics('sync_resource', done, 'designs')({ method: 'PUT' }, res);
    res.statusCode = 409;
    res.emit('close');
    await registeredFlush();

    const attributes = {
      route: 'sync_resource',
      method: 'PUT',
      status: '4xx',
      resource: 'designs',
    };
    expect(mocks.count).toHaveBeenCalledWith('http.requests', 1, { attributes });
    expect(mocks.histogram).toHaveBeenCalledWith('http.request.duration', expect.any(Number), {
      unit: 'ms',
      attributes,
    });
    expect(mocks.flush).toHaveBeenCalledTimes(1);
  });

  it('labels a response the client abandoned as aborted, not by its default status', async () => {
    const { withRequestMetrics } = await load(PRODUCTION);
    const res = new FakeResponse();
    res.writableFinished = false;
    await withRequestMetrics('mcp', done)({ method: 'POST' }, res);
    res.emit('close');
    await registeredFlush();

    expect(mocks.count).toHaveBeenCalledWith('http.requests', 1, {
      attributes: { route: 'mcp', method: 'POST', status: 'aborted' },
    });
  });

  it('flushes after the handler finishes, so a write that ends after a disconnect is sent', async () => {
    const { withRequestMetrics, recordSyncCommit } = await load(PRODUCTION);
    const write = deferred();
    const res = new FakeResponse();
    const served = withRequestMetrics(
      'sync_resource',
      async (_req: FakeRequest, _res: FakeResponse) => {
        await write.promise;
        recordSyncCommit('layouts', 'put');
      },
      'layouts'
    )({ method: 'PUT' }, res);
    res.writableFinished = false;
    res.emit('close');
    await Promise.resolve();
    expect(mocks.flush).not.toHaveBeenCalled();

    write.resolve();
    await served;
    await registeredFlush();

    const commit = mocks.count.mock.calls.findIndex(([name]) => name === 'sync.commits');
    expect(commit).toBeGreaterThanOrEqual(0);
    expect(mocks.flush).toHaveBeenCalledTimes(1);
    expect(mocks.count.mock.invocationCallOrder[commit]).toBeLessThan(
      mocks.flush.mock.invocationCallOrder[0] ?? 0
    );
  });

  it('keeps the method and status attributes bounded', async () => {
    const { withRequestMetrics } = await load(PRODUCTION);
    const res = new FakeResponse();
    await withRequestMetrics('mcp', done)({ method: 'PROPFIND' }, res);
    res.statusCode = 999;
    res.emit('close');
    await registeredFlush();

    expect(mocks.count).toHaveBeenCalledWith('http.requests', 1, {
      attributes: { route: 'mcp', method: 'other', status: 'other' },
    });
  });

  it('passes a handler error through and still settles the registered promise', async () => {
    const { withRequestMetrics } = await load(PRODUCTION);
    const res = new FakeResponse();
    const failure = new Error('handler failed');
    const served = withRequestMetrics('mcp', () => Promise.reject(failure))(
      { method: 'POST' },
      res
    );

    await expect(served).rejects.toBe(failure);
    res.emit('close');
    await expect(registeredFlush()).resolves.toBeUndefined();
  });

  it('settles the registered promise when the SDK throws or the flush fails', async () => {
    const { withRequestMetrics } = await load(PRODUCTION);
    mocks.count.mockImplementation(() => {
      throw new Error('sdk failure');
    });
    mocks.flush.mockImplementation(() => Promise.reject(new Error('network down')));
    const res = new FakeResponse();
    await withRequestMetrics('mcp', done)({ method: 'POST' }, res);

    expect(() => res.emit('close')).not.toThrow();
    await expect(registeredFlush()).resolves.toBeUndefined();
  });

  it('gives up on a flush that never settles after five seconds', async () => {
    vi.useFakeTimers();
    try {
      const { withRequestMetrics } = await load(PRODUCTION);
      mocks.flush.mockImplementation(() => new Promise<void>(() => {}));
      const res = new FakeResponse();
      await withRequestMetrics('mcp', done)({ method: 'POST' }, res);
      res.emit('close');
      let settled = false;
      void registeredFlush().then(() => {
        settled = true;
      });

      await vi.advanceTimersByTimeAsync(4_999);
      expect(settled).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      expect(settled).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('runs the handler when waitUntil throws', async () => {
    const { withRequestMetrics } = await load(PRODUCTION);
    mocks.waitUntil.mockImplementation(() => {
      throw new Error('no request context');
    });

    await expect(
      withRequestMetrics('mcp', done)({ method: 'POST' }, new FakeResponse())
    ).resolves.toBe('handled');
  });

  it('skips a response that cannot report its close', async () => {
    const { withRequestMetrics } = await load(PRODUCTION);
    await withRequestMetrics('mcp', done)({ method: 'POST' }, { statusCode: 200 });

    expect(mocks.waitUntil).not.toHaveBeenCalled();
  });

  it('builds one client for every request', async () => {
    const { withRequestMetrics } = await load(PRODUCTION);
    const wrapped = withRequestMetrics('mcp', done);
    await wrapped({ method: 'POST' }, new FakeResponse());
    await wrapped({ method: 'GET' }, new FakeResponse());

    expect(mocks.constructed).toHaveLength(1);
  });
});

describe('recordSyncCommit', () => {
  it('counts the write by resource and operation', async () => {
    const { recordSyncCommit } = await load(PRODUCTION);
    recordSyncCommit('layouts', 'delete');

    expect(mocks.count).toHaveBeenCalledWith('sync.commits', 1, {
      attributes: { resource: 'layouts', operation: 'delete' },
    });
  });

  it('records nothing outside production', async () => {
    const { recordSyncCommit } = await load({ VITE_PUBLIC_POSTHOG_KEY: 'phc_test' });
    recordSyncCommit('layouts', 'put');

    expect(mocks.count).not.toHaveBeenCalled();
  });

  it('never throws when the SDK throws', async () => {
    const { recordSyncCommit } = await load(PRODUCTION);
    mocks.count.mockImplementation(() => {
      throw new Error('sdk failure');
    });

    expect(() => recordSyncCommit('designs', 'put')).not.toThrow();
  });
});

describe('deliverServerEvent', () => {
  const fetchMock = vi.fn<typeof fetch>();
  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('tells whether PostHog took the event', async () => {
    const { deliverServerEvent } = await load(PRODUCTION);
    fetchMock.mockResolvedValueOnce(new Response(null));
    await expect(deliverServerEvent('report', 'chat-1', { kind: 'problem' })).resolves.toBe(true);
    expect(JSON.parse(fetchMock.mock.calls[0][1]?.body as string)).toEqual({
      api_key: 'phc_test',
      event: 'report',
      properties: { distinct_id: 'chat-1', $process_person_profile: false, kind: 'problem' },
    });
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 401 }));
    await expect(deliverServerEvent('report', 'chat-1', {})).resolves.toBe(false);
    fetchMock.mockRejectedValueOnce(new TypeError('offline'));
    await expect(deliverServerEvent('report', 'chat-1', {})).resolves.toBe(false);
  });

  it('sends nothing outside production, and says so', async () => {
    const { deliverServerEvent } = await load({ ...PRODUCTION, VERCEL_ENV: 'preview' });
    await expect(deliverServerEvent('report', 'chat-1', {})).resolves.toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
