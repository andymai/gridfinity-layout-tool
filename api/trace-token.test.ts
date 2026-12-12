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
  probe: vi.fn(),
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

/** A Redis whose INCR gives `count`, holding `values`, each with its time left in ms. */
function redisCounting(count: number, values: Record<string, [string, number]> = {}) {
  const held = new Map(Object.entries(values));
  const chain = {
    incrby: () => chain,
    expire: () => chain,
    exec: mocks.exec,
  };
  mocks.exec.mockResolvedValue([
    [null, count],
    [null, 1],
  ]);
  return {
    held,
    multi: () => chain,
    get: async (key: string) => held.get(key)?.[0] ?? null,
    pttl: async (key: string) => held.get(key)?.[1] ?? -2,
    set: async (key: string, value: string, _ex: string, seconds: number, only?: string) => {
      if (only === 'NX' && held.has(key)) return null;
      held.set(key, [value, seconds * 1000]);
      return 'OK';
    },
    del: async (key: string) => Number(held.delete(key)),
  };
}

const answering = (status: number) => async () => new Response(null, { status });

describe('trace-token', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv('TRACE_SERVER_ENABLED', 'true');
    vi.stubEnv('TRACE_SERVER_URL', 'https://trace.example/');
    vi.stubEnv('TRACE_TOKEN_SECRET', 'secret');
    vi.stubEnv('VERCEL_ENV', 'preview');
    mocks.checkRateLimit.mockResolvedValue({ allowed: true });
    mocks.getRedis.mockReturnValue(redisCounting(1));
    mocks.probe.mockImplementation(answering(401));
    vi.stubGlobal('fetch', mocks.probe);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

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

  it('503s past the daily cap, with the UTC midnight when it opens again', async () => {
    vi.useFakeTimers({ now: new Date('2026-12-11T23:30:00Z'), toFake: ['Date'] });
    vi.stubEnv('TRACE_DAILY_CAP', '10');
    mocks.getRedis.mockReturnValue(redisCounting(11));
    const res = await handle();
    expect(res._status).toBe(503);
    expect(res._body).toMatchObject({
      rest: { reason: 'full', until: '2026-12-12T00:00:00.000Z' },
    });
    expect(mocks.probe).not.toHaveBeenCalled();
  });

  it('reports a pause, a refusal and a spent day to GET, and asks the service nothing', async () => {
    vi.useFakeTimers({ now: new Date('2026-12-11T10:00:00Z'), toFake: ['Date'] });
    vi.stubEnv('TRACE_PAUSED_UNTIL', '2027-01-01');
    expect((await handle('GET'))._body).toEqual({
      enabled: false,
      rest: { reason: 'paused', until: '2027-01-01T00:00:00.000Z' },
    });
    vi.stubEnv('TRACE_PAUSED_UNTIL', '2026-12-01');
    expect((await handle('GET'))._body).toEqual({ enabled: true });

    mocks.getRedis.mockReturnValue(redisCounting(1, { 'trace:down': ['404', 120_000] }));
    expect((await handle('GET'))._body).toEqual({
      enabled: false,
      rest: { reason: 'unavailable', until: '2026-12-11T10:02:00.000Z' },
    });

    vi.stubEnv('TRACE_DAILY_CAP', '10');
    mocks.getRedis.mockReturnValue(redisCounting(1, { 'trace:tokens:2026-12-11': ['10', -1] }));
    expect((await handle('GET'))._body).toEqual({
      enabled: false,
      rest: { reason: 'full', until: '2026-12-12T00:00:00.000Z' },
    });
    expect(mocks.probe).not.toHaveBeenCalled();
    expect(mocks.exec).not.toHaveBeenCalled();
  });

  it('gives no token and counts none while tracing is paused', async () => {
    vi.stubEnv('TRACE_PAUSED_UNTIL', '2099-01-01T00:00:00Z');
    const res = await handle();
    expect(res._status).toBe(503);
    expect(res._body).toMatchObject({
      rest: { reason: 'paused', until: '2099-01-01T00:00:00.000Z' },
    });
    expect(mocks.exec).not.toHaveBeenCalled();
    expect(mocks.probe).not.toHaveBeenCalled();
  });

  it('asks the service without a token before it gives one, and gives one while Modal starts it', async () => {
    for (const status of [401, 204, 503, 502]) {
      mocks.probe.mockImplementation(answering(status));
      const redis = redisCounting(1);
      mocks.getRedis.mockReturnValue(redis);
      expect((await handle())._status).toBe(201);
      expect(redis.held.has('trace:down')).toBe(false);
    }
    expect(mocks.probe).toHaveBeenCalledWith(
      'https://trace.example/warm',
      expect.not.objectContaining({ headers: expect.anything() })
    );
    mocks.probe.mockRejectedValue(new TypeError('fetch failed'));
    expect((await handle())._status).toBe(201);
  });

  it('marks the service down when Modal refuses it, and later requests do not ask again', async () => {
    mocks.probe.mockImplementation(answering(404));
    const redis = redisCounting(1);
    mocks.getRedis.mockReturnValue(redis);
    const res = await handle();
    expect(res._status).toBe(503);
    expect(res._body).toMatchObject({ rest: { reason: 'unavailable' } });
    expect(redis.held.get('trace:down')).toEqual(['404', 300_000]);

    mocks.probe.mockClear();
    expect((await handle())._status).toBe(503);
    expect(mocks.probe).not.toHaveBeenCalled();
  });

  it('marks the service down when a start that Modal began a minute ago still does not answer', async () => {
    vi.useFakeTimers({ now: new Date('2026-12-11T10:00:00Z'), toFake: ['Date'] });
    const began = (secondsAgo: number) =>
      redisCounting(1, { 'trace:cold': [String(Date.now() - secondsAgo * 1000), 60_000] });
    mocks.probe.mockImplementation(answering(503));

    mocks.getRedis.mockReturnValue(began(30));
    expect((await handle())._status).toBe(201);

    const stuck = began(61);
    mocks.getRedis.mockReturnValue(stuck);
    expect((await handle())._status).toBe(503);
    expect(stuck.held.has('trace:down')).toBe(true);

    const started = began(61);
    mocks.getRedis.mockReturnValue(started);
    mocks.probe.mockImplementation(answering(401));
    expect((await handle())._status).toBe(201);
    expect(started.held.has('trace:cold')).toBe(false);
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
    expect(body.expiresInSeconds).toBe(600);
    expect(traceTokenValid('secret', body.token, Math.floor(Date.now() / 1000))).toBe(true);
    expect(traceTokenValid('other', body.token, Math.floor(Date.now() / 1000))).toBe(false);
  });
});
