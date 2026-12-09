/**
 * The GPU trace token endpoint: off unless switched on and configured, rate
 * limited per IP, capped per day (closed in production without Redis), and
 * every token it hands out verifies with the shared secret.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { traceTokenValid } from './_lib/traceToken.js';

const mocks = vi.hoisted(() => ({
  checkRateLimit: vi.fn(),
  getRedis: vi.fn(),
  exec: vi.fn(),
}));

vi.mock('./_lib/rateLimit.js', () => ({
  checkRateLimit: mocks.checkRateLimit,
  getRedis: mocks.getRedis,
  getClientIP: () => '203.0.113.1',
}));

function createResponse() {
  const res = {
    _status: 0,
    _body: null as unknown,
    status(code: number) {
      res._status = code;
      return res;
    },
    json(body: unknown) {
      res._body = body;
      return res;
    },
    setHeader() {
      return res;
    },
    end() {
      return res;
    },
  };
  return res as unknown as VercelResponse & { _status: number; _body: unknown };
}

async function handle(method = 'POST', headers: Record<string, string> = {}) {
  const res = createResponse();
  const mod = await import('./trace-token.js');
  await mod.default({ method, headers } as unknown as VercelRequest, res);
  return res;
}

function redisCounting(count: number) {
  const chain = {
    incrby: () => chain,
    expire: () => chain,
    exec: mocks.exec,
  };
  mocks.exec.mockResolvedValue([
    [null, count],
    [null, 1],
  ]);
  return { multi: () => chain };
}

describe('trace-token', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv('TRACE_SERVER_ENABLED', 'true');
    vi.stubEnv('TRACE_SERVER_URL', 'https://trace.example/');
    vi.stubEnv('TRACE_TOKEN_SECRET', 'secret');
    vi.stubEnv('VERCEL_ENV', 'preview');
    mocks.checkRateLimit.mockResolvedValue({ allowed: true });
    mocks.getRedis.mockReturnValue(redisCounting(1));
  });

  afterEach(() => vi.unstubAllEnvs());

  it('rejects unsupported methods with 405', async () => {
    expect((await handle('PUT'))._status).toBe(405);
  });

  it('tells GET whether server tracing is on, without a token or a count', async () => {
    const on = await handle('GET');
    expect(on._status).toBe(200);
    expect(on._body).toEqual({ enabled: true });
    vi.stubEnv('TRACE_SERVER_ENABLED', 'false');
    expect((await handle('GET'))._body).toEqual({ enabled: false });
    expect(mocks.checkRateLimit).not.toHaveBeenCalled();
    expect(mocks.exec).not.toHaveBeenCalled();
  });

  it.each([
    ['switched off', 'TRACE_SERVER_ENABLED', 'false'],
    ['without a service URL', 'TRACE_SERVER_URL', ''],
    ['without the shared secret', 'TRACE_TOKEN_SECRET', ''],
  ])('503s %s, so the client traces on the device', async (_, name, value) => {
    vi.stubEnv(name, value);
    const res = await handle();
    expect(res._status).toBe(503);
    expect(mocks.checkRateLimit).not.toHaveBeenCalled();
  });

  it('gives no token to a page on another site', async () => {
    const res = await handle('POST', {
      origin: 'https://elsewhere.example',
      host: 'gridfinitylayouttool.com',
    });
    expect(res._status).toBe(403);
    expect(mocks.checkRateLimit).not.toHaveBeenCalled();
    expect(mocks.exec).not.toHaveBeenCalled();
  });

  it("gives a token to the site's own pages", async () => {
    const res = await handle('POST', {
      origin: 'https://gridfinitylayouttool.com',
      host: 'gridfinitylayouttool.com',
    });
    expect(res._status).toBe(201);
  });

  it('429s when the IP is over its limit', async () => {
    mocks.checkRateLimit.mockResolvedValue({ allowed: false, retryAfterSeconds: 60 });
    const res = await handle();
    expect(res._status).toBe(429);
    expect(mocks.checkRateLimit).toHaveBeenCalledWith('203.0.113.1', 'trace.token');
  });

  it('503s past the daily cap', async () => {
    vi.stubEnv('TRACE_DAILY_CAP', '10');
    mocks.getRedis.mockReturnValue(redisCounting(11));
    expect((await handle())._status).toBe(503);
  });

  it('503s in production without Redis, since the cap bounds the GPU bill', async () => {
    vi.stubEnv('VERCEL_ENV', 'production');
    mocks.getRedis.mockReturnValue(null);
    expect((await handle())._status).toBe(503);
  });

  it('hands out a token the service verifies, and the trace URL', async () => {
    const res = await handle();
    expect(res._status).toBe(201);
    const body = res._body as { token: string; url: string; expiresInSeconds: number };
    expect(body.url).toBe('https://trace.example/trace');
    expect(body.expiresInSeconds).toBe(300);
    expect(traceTokenValid('secret', body.token, Math.floor(Date.now() / 1000))).toBe(true);
    expect(traceTokenValid('other', body.token, Math.floor(Date.now() / 1000))).toBe(false);
  });
});
