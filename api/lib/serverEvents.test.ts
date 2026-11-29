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
}

async function load(env: { VERCEL_ENV?: string; VITE_PUBLIC_POSTHOG_KEY?: string }) {
  vi.stubEnv('VERCEL_ENV', env.VERCEL_ENV ?? '');
  vi.stubEnv('VITE_PUBLIC_POSTHOG_KEY', env.VITE_PUBLIC_POSTHOG_KEY ?? '');
  vi.resetModules();
  return import('./serverEvents');
}

const PRODUCTION = { VERCEL_ENV: 'production', VITE_PUBLIC_POSTHOG_KEY: 'phc_test' };

function registeredFlush(): Promise<unknown> {
  const promise: unknown = mocks.waitUntil.mock.calls[0]?.[0];
  expect(promise).toBeInstanceOf(Promise);
  return promise as Promise<unknown>;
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

describe('observeHttpRequest', () => {
  it('records nothing outside production', async () => {
    const { observeHttpRequest } = await load({
      VERCEL_ENV: 'preview',
      VITE_PUBLIC_POSTHOG_KEY: 'phc_test',
    });
    const res = new FakeResponse();
    observeHttpRequest(res, 'mcp', 'POST');
    res.emit('close');

    expect(mocks.constructed).toHaveLength(0);
    expect(mocks.waitUntil).not.toHaveBeenCalled();
    expect(mocks.count).not.toHaveBeenCalled();
  });

  it('records nothing without the project key', async () => {
    const { observeHttpRequest } = await load({ VERCEL_ENV: 'production' });
    const res = new FakeResponse();
    observeHttpRequest(res, 'mcp', 'POST');
    res.emit('close');

    expect(mocks.constructed).toHaveLength(0);
    expect(mocks.waitUntil).not.toHaveBeenCalled();
  });

  it('names the service and registers the flush before the response closes', async () => {
    const { observeHttpRequest } = await load(PRODUCTION);
    const res = new FakeResponse();
    observeHttpRequest(res, 'mcp', 'POST');

    expect(mocks.constructed).toEqual([
      {
        token: 'phc_test',
        options: { host: 'https://us.i.posthog.com', metrics: { serviceName: 'gridfinity-api' } },
      },
    ]);
    expect(mocks.waitUntil).toHaveBeenCalledTimes(1);
    expect(mocks.count).not.toHaveBeenCalled();
    expect(mocks.flush).not.toHaveBeenCalled();
  });

  it('counts the request, records its latency and flushes on close', async () => {
    const { observeHttpRequest } = await load(PRODUCTION);
    const res = new FakeResponse();
    observeHttpRequest(res, 'sync_resource', 'PUT', 'designs');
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

  it('keeps the method and status attributes bounded', async () => {
    const { observeHttpRequest } = await load(PRODUCTION);
    const res = new FakeResponse();
    observeHttpRequest(res, 'mcp', 'PROPFIND');
    res.statusCode = 999;
    res.emit('close');
    await registeredFlush();

    expect(mocks.count).toHaveBeenCalledWith('http.requests', 1, {
      attributes: { route: 'mcp', method: 'other', status: 'other' },
    });
  });

  it('settles the registered promise when the SDK throws or the flush fails', async () => {
    const { observeHttpRequest } = await load(PRODUCTION);
    mocks.count.mockImplementation(() => {
      throw new Error('sdk failure');
    });
    mocks.flush.mockImplementation(() => Promise.reject(new Error('network down')));
    const res = new FakeResponse();
    observeHttpRequest(res, 'mcp', 'POST');

    expect(() => res.emit('close')).not.toThrow();
    await expect(registeredFlush()).resolves.toBeUndefined();
  });

  it('never throws when waitUntil throws', async () => {
    const { observeHttpRequest } = await load(PRODUCTION);
    mocks.waitUntil.mockImplementation(() => {
      throw new Error('no request context');
    });

    expect(() => observeHttpRequest(new FakeResponse(), 'mcp', 'POST')).not.toThrow();
  });

  it('skips a response that cannot report its close', async () => {
    const { observeHttpRequest } = await load(PRODUCTION);
    observeHttpRequest({ statusCode: 200 }, 'mcp', 'POST');

    expect(mocks.waitUntil).not.toHaveBeenCalled();
  });

  it('builds one client for every request', async () => {
    const { observeHttpRequest } = await load(PRODUCTION);
    observeHttpRequest(new FakeResponse(), 'mcp', 'POST');
    observeHttpRequest(new FakeResponse(), 'mcp', 'GET');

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
