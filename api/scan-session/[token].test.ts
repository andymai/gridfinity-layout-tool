/**
 * Tests for the phone-scan handoff endpoint. Invariants: uploads only land in
 * still-live sessions and never extend the advertised TTL (KEEPTTL), polling
 * delivers a ready result idempotently, and corrupt records read as expired
 * rather than 500.
 */

import { createHash, createHmac, randomUUID } from 'crypto';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import type { VercelRequest, VercelResponse } from '@vercel/node';

const mocks = vi.hoisted(() => ({
  checkRateLimit: vi.fn(),
  getRedis: vi.fn(),
  exists: vi.fn(),
  get: vi.fn(),
  ttl: vi.fn(),
  zrevrange: vi.fn(),
  multi: vi.fn(),
  zadd: vi.fn(),
  zremrangebyrank: vi.fn(),
  expire: vi.fn(),
  exec: vi.fn(),
  set: vi.fn(),
  appendAssistantScanPhoto: vi.fn(),
  validateScanSvg: vi.fn(),
}));

vi.mock('../_lib/rateLimit.js', () => ({
  checkRateLimit: mocks.checkRateLimit,
  getRedis: mocks.getRedis,
  getClientIP: () => '203.0.113.1',
}));

vi.mock('../_lib/assistantScan.js', () => ({
  appendAssistantScanPhoto: mocks.appendAssistantScanPhoto,
}));

vi.mock('../_lib/scanSession.js', async (importOriginal) => ({
  ...(await importOriginal()),
  validateScanSvg: mocks.validateScanSvg,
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

const TOKEN = randomUUID();

async function handle(
  method: string,
  token: unknown = TOKEN,
  body: unknown = {},
  headers: Record<string, string> = {}
) {
  const res = createResponse();
  const mod = await import('./[token].js');
  await mod.default({ method, query: { token }, headers, body } as unknown as VercelRequest, res);
  return res;
}

/** The header that the trace service relays outlines with, as services/trace/trace_service/relay.py signs it. */
function relayHeader(secret: string, scan: string, svg: string, exp: number): string {
  const digest = createHash('sha256').update(svg).digest('hex');
  const mac = createHmac('sha256', secret)
    .update(`relay.v1.${scan}.${exp}.${digest}`)
    .digest('base64url');
  return `v1.${exp}.${mac}`;
}

/** What Redis holds for the session, and the newest report of its phone. */
function stored(record: string | null, newestReport: string | null = null): void {
  mocks.get.mockResolvedValue(record);
  mocks.zrevrange.mockResolvedValue(newestReport === null ? [] : [newestReport]);
}

describe('scan-session/[token]', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.checkRateLimit.mockResolvedValue({ allowed: true });
    mocks.getRedis.mockReturnValue({
      exists: mocks.exists,
      get: mocks.get,
      ttl: mocks.ttl,
      zrevrange: mocks.zrevrange,
      multi: mocks.multi,
      set: mocks.set,
    });
    mocks.ttl.mockResolvedValue(420);
    mocks.zrevrange.mockResolvedValue([]);
    const chain = {
      zadd: mocks.zadd,
      zremrangebyrank: mocks.zremrangebyrank,
      expire: mocks.expire,
      exec: mocks.exec,
    };
    mocks.multi.mockReturnValue(chain);
    mocks.zadd.mockReturnValue(chain);
    mocks.zremrangebyrank.mockReturnValue(chain);
    mocks.expire.mockReturnValue(chain);
    mocks.appendAssistantScanPhoto.mockResolvedValue({ photo: 3 });
    mocks.get.mockResolvedValue(
      JSON.stringify({ status: 'pending', createdAt: '2026-12-11T00:00:00Z' })
    );
    mocks.exec.mockResolvedValue([]);
    mocks.exists.mockResolvedValue(1);
    mocks.set.mockResolvedValue('OK');
    mocks.validateScanSvg.mockReturnValue({ valid: true, svg: '<svg/>' });
  });

  it('400s on a malformed token before touching Redis', async () => {
    const res = await handle('GET', 'not-a-uuid');
    expect(res._status).toBe(400);
    expect(mocks.get).not.toHaveBeenCalled();
  });

  it('503s when Redis is unavailable', async () => {
    mocks.getRedis.mockReturnValue(null);
    const res = await handle('GET');
    expect(res._status).toBe(503);
  });

  describe('POST (phone upload)', () => {
    it('404s with EXPIRED when the session is gone', async () => {
      stored(null);
      const res = await handle('POST');
      expect(res._status).toBe(404);
      expect((res._body as { code: string }).code).toBe('EXPIRED');
    });

    it('rejects an invalid SVG with the validator status (413 for size)', async () => {
      mocks.validateScanSvg.mockReturnValue({
        valid: false,
        error: 'SVG too large',
        code: 'SIZE_LIMIT',
      });
      const res = await handle('POST');
      expect(res._status).toBe(413);
    });

    it('stores the ready record with KEEPTTL so retries cannot extend the session', async () => {
      const res = await handle('POST', TOKEN, { svg: '<svg/>' });
      expect(res._status).toBe(200);
      const [key, value, flag] = mocks.set.mock.calls[0] as [string, string, string];
      expect(key).toContain(TOKEN);
      expect(JSON.parse(value)).toMatchObject({ status: 'ready', svg: '<svg/>' });
      expect(flag).toBe('KEEPTTL');
    });

    it('adds each photo of a scan for an assistant to its list, and gives its number', async () => {
      stored(
        JSON.stringify({ status: 'pending', createdAt: '2026-12-11T00:00:00Z', assistant: true })
      );
      const res = await handle('POST', TOKEN, { svg: '<svg/>', seq: 1700 });
      expect(res._status).toBe(200);
      expect(res._body).toEqual({ ok: true, photo: 3 });
      expect(mocks.appendAssistantScanPhoto).toHaveBeenCalledWith(expect.anything(), TOKEN, {
        svg: '<svg/>',
        seq: 1700,
      });
      expect(mocks.set).not.toHaveBeenCalled();
    });

    it.each([
      ['full', 409],
      ['expired', 404],
    ] as const)(
      'refuses a photo that a %s scan for an assistant cannot take',
      async (appended, status) => {
        stored(
          JSON.stringify({ status: 'pending', createdAt: '2026-12-11T00:00:00Z', assistant: true })
        );
        mocks.appendAssistantScanPhoto.mockResolvedValue(appended);
        const res = await handle('POST', TOKEN, { svg: '<svg/>', seq: 1 });
        expect(res._status).toBe(status);
        expect(mocks.set).not.toHaveBeenCalled();
      }
    );

    it('429s uploads when rate limited', async () => {
      mocks.checkRateLimit.mockResolvedValue({ allowed: false, retryAfterSeconds: 30 });
      const res = await handle('POST');
      expect(res._status).toBe(429);
    });

    describe('relayed by the trace service', () => {
      const SECRET = 'relay-secret';
      const now = () => Math.floor(Date.now() / 1000);

      beforeEach(() => {
        vi.stubEnv('TRACE_TOKEN_SECRET', SECRET);
        stored(
          JSON.stringify({ status: 'pending', createdAt: '2026-12-11T00:00:00Z', assistant: true })
        );
        mocks.checkRateLimit.mockResolvedValue({ allowed: false, retryAfterSeconds: 30 });
      });
      afterEach(() => {
        vi.unstubAllEnvs();
      });

      it('takes the outlines without the limit of one address, which every assistant shares', async () => {
        const header = relayHeader(SECRET, TOKEN, '<svg/>', now() + 120);
        const res = await handle('POST', TOKEN, { svg: '<svg/>' }, { 'x-trace-relay': header });
        expect(res._status).toBe(200);
        expect(res._body).toEqual({ ok: true, photo: 3 });
        expect(mocks.checkRateLimit).not.toHaveBeenCalled();
      });

      it.each([
        ['another scan', () => relayHeader(SECRET, randomUUID(), '<svg/>', now() + 120)],
        ['other outlines', () => relayHeader(SECRET, TOKEN, '<svg />', now() + 120)],
        ['another secret', () => relayHeader('other', TOKEN, '<svg/>', now() + 120)],
        ['an old header', () => relayHeader(SECRET, TOKEN, '<svg/>', now() - 1)],
      ])('holds a header for %s to the limit of its address', async (_, header) => {
        const res = await handle('POST', TOKEN, { svg: '<svg/>' }, { 'x-trace-relay': header() });
        expect(res._status).toBe(429);
        expect(mocks.appendAssistantScanPhoto).not.toHaveBeenCalled();
      });

      it('holds every upload to the limit while the app has no trace secret', async () => {
        vi.stubEnv('TRACE_TOKEN_SECRET', '');
        const header = relayHeader('', TOKEN, '<svg/>', now() + 120);
        const res = await handle('POST', TOKEN, { svg: '<svg/>' }, { 'x-trace-relay': header });
        expect(res._status).toBe(429);
      });
    });
  });

  describe('POST (phone step)', () => {
    it('adds the report to the set of its session, scored by the number of the phone', async () => {
      const res = await handle('POST', TOKEN, { step: 'photo', seq: 1700 });
      expect(res._status).toBe(200);
      expect(mocks.checkRateLimit).toHaveBeenCalledWith('203.0.113.1', 'scan.step');
      const stepKey = `scan:session:${TOKEN}:step`;
      expect(mocks.zadd).toHaveBeenCalledWith(stepKey, 1700, '1700:photo');
      expect(mocks.zremrangebyrank).toHaveBeenCalledWith(stepKey, 0, -4);
      expect(mocks.expire).toHaveBeenCalledWith(stepKey, 420);
      expect(mocks.exec).toHaveBeenCalledTimes(1);
      // The outline's record is not read or written.
      expect(mocks.validateScanSvg).not.toHaveBeenCalled();
      expect(mocks.set).not.toHaveBeenCalled();
    });

    it('400s on a step or a number it cannot take, and writes nothing', async () => {
      const bad = [
        { step: 'sent', seq: 1 },
        { step: 'done', seq: 1 },
        { step: 3, seq: 1 },
        { step: null, seq: 1 },
        { step: 'photo' },
        { step: 'photo', seq: '1' },
        { step: 'photo', seq: -1 },
        { step: 'photo', seq: 1.5 },
        { step: 'photo', seq: 2 ** 60 },
      ];
      for (const body of bad) {
        expect((await handle('POST', TOKEN, body))._status).toBe(400);
      }
      expect(mocks.multi).not.toHaveBeenCalled();
    });

    it('never lets the reports outlive a session in its last second, or one with no expiry', async () => {
      const seconds = async (ttl: number): Promise<number> => {
        mocks.expire.mockClear();
        mocks.ttl.mockResolvedValue(ttl);
        await handle('POST', TOKEN, { step: 'photo', seq: 1 });
        return (mocks.expire.mock.calls[0] as [string, number])[1];
      };
      expect(await seconds(0)).toBe(1);
      expect(await seconds(-1)).toBe(600);
      expect(await seconds(9000)).toBe(600);
    });

    it('404s with EXPIRED when the session is gone, and writes nothing', async () => {
      mocks.ttl.mockResolvedValue(-2);
      const res = await handle('POST', TOKEN, { step: 'opened', seq: 1 });
      expect(res._status).toBe(404);
      expect((res._body as { code: string }).code).toBe('EXPIRED');
      expect(mocks.multi).not.toHaveBeenCalled();
    });

    it('429s steps when rate limited', async () => {
      mocks.checkRateLimit.mockResolvedValue({ allowed: false, retryAfterSeconds: 30 });
      const res = await handle('POST', TOKEN, { step: 'opened', seq: 1 });
      expect(res._status).toBe(429);
      expect(mocks.multi).not.toHaveBeenCalled();
    });

    it('takes a body with an outline as an upload, and keeps its number in the record', async () => {
      const res = await handle('POST', TOKEN, { svg: '<svg/>', step: 'photo', seq: 1800 });
      expect(res._status).toBe(200);
      expect(mocks.checkRateLimit).toHaveBeenCalledWith('203.0.113.1', 'scan.upload');
      const [key, value] = mocks.set.mock.calls[0] as [string, string];
      expect(key).toBe(`scan:session:${TOKEN}`);
      expect(JSON.parse(value)).toMatchObject({ status: 'ready', seq: 1800 });
      expect(mocks.multi).not.toHaveBeenCalled();
    });

    it('stores an outline with no number, or a bad one, with none', async () => {
      for (const seq of [undefined, '5', -2]) {
        mocks.set.mockClear();
        await handle('POST', TOKEN, { svg: '<svg/>', seq });
        const [, value] = mocks.set.mock.calls[0] as [string, string];
        expect(JSON.parse(value)).not.toHaveProperty('seq');
      }
    });
  });

  describe('GET (desktop poll)', () => {
    it('gives the newest report of the phone beside a pending session', async () => {
      stored(JSON.stringify({ status: 'pending', createdAt: 'x' }), '1700:photo');
      const res = await handle('GET');
      expect(res._body).toEqual({ status: 'pending', step: 'photo' });
      expect(mocks.get).toHaveBeenCalledWith(`scan:session:${TOKEN}`);
      expect(mocks.zrevrange).toHaveBeenCalledWith(`scan:session:${TOKEN}:step`, 0, 0);
    });

    it('reads an outline that is newer than every report as sent', async () => {
      stored(
        JSON.stringify({ status: 'ready', svg: '<svg/>', createdAt: 'x', seq: 1800 }),
        '1750:review'
      );
      expect((await handle('GET'))._body).toMatchObject({ status: 'ready', step: 'sent' });
    });

    it('follows the phone into its next scan, with the last outline still there', async () => {
      stored(
        JSON.stringify({ status: 'ready', svg: '<svg/>', createdAt: 'x', seq: 1800 }),
        '1900:opened'
      );
      expect((await handle('GET'))._body).toMatchObject({
        status: 'ready',
        svg: '<svg/>',
        step: 'opened',
      });
    });

    it('reports pending while the phone has not uploaded', async () => {
      stored(JSON.stringify({ status: 'pending', createdAt: 'x' }), null);
      const res = await handle('GET');
      expect(res._status).toBe(200);
      expect(res._body).toEqual({ status: 'pending', step: null });
    });

    it('delivers a ready result and keeps it available for retry (idempotent)', async () => {
      stored(JSON.stringify({ status: 'ready', svg: '<svg/>', createdAt: 'x' }), null);
      const res = await handle('GET');
      expect(res._status).toBe(200);
      expect(res._body).toMatchObject({ status: 'ready', svg: '<svg/>' });
      // Idempotent delivery: the record must NOT be consumed on read.
      expect(mocks.set).not.toHaveBeenCalled();
    });

    it('404s with EXPIRED when the session vanished', async () => {
      stored(null, null);
      const res = await handle('GET');
      expect(res._status).toBe(404);
      expect((res._body as { code: string }).code).toBe('EXPIRED');
    });

    it('treats a corrupt record as expired rather than 500', async () => {
      stored('{not json', null);
      const res = await handle('GET');
      expect(res._status).toBe(404);
      expect((res._body as { code: string }).code).toBe('EXPIRED');
    });
  });

  it('405s other methods listing GET, POST', async () => {
    const res = await handle('DELETE');
    expect(res._status).toBe(405);
  });
});
