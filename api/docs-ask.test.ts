/**
 * The gates in front of Ask AI: the kill switch, the origin check, the body
 * checks, the per-IP limit and the daily spend cap, each before any model call.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import type * as Traces from './_lib/docsAsk/traces.js';

const mocks = vi.hoisted(() => ({
  checkRateLimit: vi.fn(),
  getRedis: vi.fn(),
  sendAskFeedback: vi.fn(),
  sendAskReport: vi.fn(),
}));

vi.mock('./_lib/rateLimit.js', () => ({
  checkRateLimit: mocks.checkRateLimit,
  getRedis: mocks.getRedis,
  getClientIP: () => '203.0.113.1',
}));

vi.mock('./_lib/docsAsk/traces.js', async (importOriginal) => ({
  sendAskRefusal: (await importOriginal<typeof Traces>()).sendAskRefusal,
  sendAskFeedback: mocks.sendAskFeedback,
  sendAskReport: mocks.sendAskReport,
  sendAskTrace: vi.fn(),
}));

function createResponse() {
  const res = {
    _status: 0,
    _body: null as unknown,
    _headers: {} as Record<string, unknown>,
    headersSent: false,
    status(code: number) {
      res._status = code;
      return res;
    },
    json(body: unknown) {
      res._body = body;
      return res;
    },
    setHeader(name: string, value: unknown) {
      res._headers[name.toLowerCase()] = value;
      return res;
    },
    end() {
      return res;
    },
  };
  return res as unknown as VercelResponse & {
    _status: number;
    _body: unknown;
    _headers: Record<string, unknown>;
  };
}

async function handle(
  method: string,
  body?: unknown,
  headers: Record<string, string> = {},
  query: Record<string, string> = {}
) {
  const res = createResponse();
  const mod = await import('./docs-ask.js');
  const sent = method === 'POST' ? { 'content-type': 'application/json', ...headers } : headers;
  await mod.default(
    { method, headers: sent, body, query, on: vi.fn() } as unknown as VercelRequest,
    res
  );
  return res;
}

const question = {
  op: 'ask',
  sessionId: 'abc12345-tab',
  question: 'How do layers work?',
  page: '/layouts/layers',
  locale: 'en',
  turns: [],
};

describe('docs-ask', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv('DOCS_ASSISTANT_ENABLED', 'true');
    vi.stubEnv('ANTHROPIC_API_KEY', 'test-key');
    vi.stubEnv('VERCEL_ENV', 'preview');
    mocks.checkRateLimit.mockResolvedValue({ allowed: true });
    mocks.getRedis.mockReturnValue({ get: vi.fn().mockResolvedValue('0') });
  });
  afterEach(() => vi.unstubAllEnvs());

  it('reports itself off without the switch or a key, and asks nothing', async () => {
    vi.stubEnv('DOCS_ASSISTANT_ENABLED', 'false');
    expect((await handle('GET'))._body).toEqual({ enabled: false, resting: false });
    expect((await handle('POST', question))._status).toBe(503);
    vi.stubEnv('DOCS_ASSISTANT_ENABLED', 'true');
    vi.stubEnv('ANTHROPIC_API_KEY', '');
    expect((await handle('POST', question))._status).toBe(503);
  });

  it('reports resting once the day reaches the cap', async () => {
    vi.stubEnv('DOCS_ASSISTANT_DAILY_CAP_USD', '5');
    mocks.getRedis.mockReturnValue({ get: vi.fn().mockResolvedValue('5.01') });
    const back = expect.stringMatching(/^\d{4}-\d\d-\d\dT00:00:00\.000Z$/) as unknown;
    expect((await handle('GET'))._body).toEqual({ enabled: true, resting: true, backAt: back });
    const res = await handle('POST', question);
    expect(res._status).toBe(429);
    expect(res._body).toMatchObject({ code: 'RESTING', backAt: back });
  });

  describe('the event of a refused question', () => {
    const sent: string[] = [];

    beforeEach(() => {
      sent.length = 0;
      vi.stubEnv('VERCEL_ENV', 'production');
      vi.stubEnv('VITE_PUBLIC_POSTHOG_KEY', 'phc_test');
      vi.stubGlobal(
        'fetch',
        vi.fn((_url: string, init: RequestInit) => {
          sent.push(init.body as string);
          return Promise.resolve(new Response(null));
        })
      );
    });
    afterEach(() => vi.unstubAllGlobals());

    it('tells only the reason and the door, and goes out only with analytics on', async () => {
      vi.stubEnv('DOCS_ASSISTANT_DAILY_CAP_USD', '5');
      mocks.getRedis.mockReturnValue({ get: vi.fn().mockResolvedValue('5.01') });
      expect((await handle('POST', question))._status).toBe(429);
      expect((await handle('POST', { ...question, analytics: false }))._status).toBe(429);
      expect(sent).toEqual([]);

      const res = await handle('POST', { ...question, analytics: true });
      expect(res._status).toBe(429);
      expect(res._body).toMatchObject({ code: 'RESTING' });
      expect(sent.map((body) => JSON.parse(body) as unknown)).toEqual([
        {
          api_key: 'phc_test',
          event: 'ask_ai_refused',
          properties: {
            distinct_id: 'docs-ask',
            $process_person_profile: false,
            code: 'resting',
            door: 'docs',
            staff: false,
          },
        },
      ]);
      expect(sent[0]).not.toContain(question.question);
      expect(sent[0]).not.toContain(question.sessionId);
    });

    it('does not go out for the hourly limit, a malformed request or a large body', async () => {
      const asked = { ...question, analytics: true };
      expect((await handle('POST', { ...asked, question: '' }))._status).toBe(400);
      const padding = 'x'.repeat(600 * 1024);
      expect((await handle('POST', { ...asked, padding }))._status).toBe(413);
      mocks.checkRateLimit.mockResolvedValue({ allowed: false, retryAfterSeconds: 60 });
      expect((await handle('POST', asked))._status).toBe(429);
      expect(sent).toEqual([]);
    });
  });

  it('refuses another site', async () => {
    const res = await handle('POST', question, {
      origin: 'https://example.com',
      host: 'gridfinitylayouttool.com',
    });
    expect(res._status).toBe(403);
    expect((await handle('POST', question, { origin: 'not a url' }))._status).toBe(403);
  });

  it('takes a request from the host that served the page, a branch alias too', async () => {
    mocks.checkRateLimit.mockResolvedValue({ allowed: false, retryAfterSeconds: 60 });
    vi.stubEnv('VERCEL_ENV', 'preview');
    const alias = 'gridfinity-layout-tool-git-feat-docs-764d1f-collective-context.vercel.app';
    const res = await handle('POST', question, { origin: `https://${alias}`, host: alias });
    expect(res._status).toBe(429);
  });

  it('refuses a body that is too large or malformed', async () => {
    expect((await handle('POST', question, { 'content-length': String(600 * 1024) }))._status).toBe(
      413
    );
    expect((await handle('POST', { ...question, padding: 'x'.repeat(600 * 1024) }))._status).toBe(
      413
    );
    expect((await handle('POST', { ...question, question: '' }))._status).toBe(400);
    expect((await handle('POST', { ...question, turns: 'nope' }))._status).toBe(400);
    // A command comes from the app panel's menu only.
    const plan = { name: 'plan', width: 6, depth: 4, unit: 'u' };
    expect((await handle('POST', { ...question, command: plan }))._status).toBe(400);
    expect(
      (await handle('POST', { ...question, command: { ...plan, name: 'wipe' } }))._status
    ).toBe(400);
    // So does the screen hint.
    expect((await handle('POST', { ...question, onScreen: 'warnings' }))._status).toBe(400);
    expect((await handle('POST', { ...question, onScreen: 'everything' }))._status).toBe(400);
  });

  it('limits each IP, a malformed question too', async () => {
    mocks.checkRateLimit.mockResolvedValue({ allowed: false, retryAfterSeconds: 60 });
    const res = await handle('POST', question);
    expect(res._status).toBe(429);
    expect(mocks.checkRateLimit).toHaveBeenCalledWith('203.0.113.1', 'docs.ask');
    expect((await handle('POST', { ...question, question: '' }))._status).toBe(429);
  });

  it('takes JSON only', async () => {
    expect((await handle('POST', question, { 'content-type': 'text/plain' }))._status).toBe(415);
  });

  it('lets a local docs site call it outside production only', async () => {
    mocks.checkRateLimit.mockResolvedValue({ allowed: false, retryAfterSeconds: 60 });
    expect((await handle('POST', question, { origin: 'http://localhost:5173' }))._status).toBe(429);
    vi.stubEnv('VERCEL_ENV', 'production');
    expect((await handle('POST', question, { origin: 'http://localhost:5173' }))._status).toBe(403);
  });

  it('sends a thumb on the trace only when the reader allows analytics', async () => {
    const thumb = {
      op: 'feedback',
      sessionId: 'abc12345-tab',
      traceId: '3f2b8c1e-5d4a-4c3b-9a2e-1f0e9d8c7b6a',
      value: -1,
    };
    expect((await handle('POST', thumb))._status).toBe(204);
    expect((await handle('POST', { ...thumb, analytics: false }))._status).toBe(204);
    expect(mocks.sendAskFeedback).not.toHaveBeenCalled();
    expect((await handle('POST', { ...thumb, analytics: true }))._status).toBe(204);
    expect(mocks.sendAskFeedback).toHaveBeenCalledWith(
      'abc12345-tab',
      '3f2b8c1e-5d4a-4c3b-9a2e-1f0e9d8c7b6a',
      -1,
      {}
    );
  });

  it('takes a reason and a note with a thumbs down only, and trims the note', async () => {
    const thumb = {
      op: 'feedback',
      sessionId: 'abc12345-tab',
      traceId: '3f2b8c1e-5d4a-4c3b-9a2e-1f0e9d8c7b6a',
      value: -1,
      analytics: true,
    };
    const detail = { ...thumb, reason: 'not_asked', note: '  It added one bin, not two.  ' };
    expect((await handle('POST', { ...detail, analytics: false }))._status).toBe(204);
    expect(mocks.sendAskFeedback).not.toHaveBeenCalled();
    expect((await handle('POST', detail))._status).toBe(204);
    expect(mocks.sendAskFeedback).toHaveBeenLastCalledWith(
      'abc12345-tab',
      '3f2b8c1e-5d4a-4c3b-9a2e-1f0e9d8c7b6a',
      -1,
      { reason: 'not_asked', note: 'It added one bin, not two.' }
    );
    // A note is cleaned as each other text is: no control bytes reach the trace.
    const dirty = { ...thumb, note: 'One\u0000 bin,\u0007 not two.' };
    expect((await handle('POST', dirty))._status).toBe(204);
    expect(mocks.sendAskFeedback).toHaveBeenLastCalledWith(thumb.sessionId, thumb.traceId, -1, {
      note: 'One bin, not two.',
    });
    expect((await handle('POST', { ...thumb, note: '   ' }))._status).toBe(204);
    expect(mocks.sendAskFeedback).toHaveBeenLastCalledWith(
      'abc12345-tab',
      '3f2b8c1e-5d4a-4c3b-9a2e-1f0e9d8c7b6a',
      -1,
      { note: '' }
    );
    for (const bad of [
      { ...detail, value: 1 },
      { ...detail, reason: 'rude' },
      { ...detail, note: 'x'.repeat(281) },
      { ...detail, note: 7 },
    ]) {
      expect((await handle('POST', bad))._status).toBe(400);
    }
    expect(mocks.sendAskFeedback).toHaveBeenCalledTimes(3);
  });

  it('puts a report that the reader sent on its trace, from the app door only', async () => {
    vi.stubEnv('APP_ASSISTANT_ENABLED', 'true');
    const report = {
      op: 'report',
      door: 'app',
      sessionId: 'abc12345-tab',
      traceId: '3f2b8c1e-5d4a-4c3b-9a2e-1f0e9d8c7b6a',
      analytics: true,
      kind: 'problem',
      text: '  The export\u0000 has no bins.  ',
    };
    for (const bad of [
      { ...report, door: 'docs' },
      { ...report, analytics: false },
      { ...report, analytics: undefined },
      { ...report, kind: 'praise' },
      { ...report, text: '   ' },
      { ...report, text: 'x'.repeat(1001) },
      { ...report, traceId: 'trace' },
    ]) {
      expect((await handle('POST', bad))._status).toBe(400);
    }
    expect(mocks.sendAskReport).not.toHaveBeenCalled();
    mocks.sendAskReport.mockResolvedValueOnce(true);
    expect((await handle('POST', report))._status).toBe(204);
    expect(mocks.checkRateLimit).toHaveBeenLastCalledWith('203.0.113.1', 'docs.feedback');
    expect(mocks.sendAskReport.mock.calls).toEqual([
      [report.sessionId, report.traceId, { kind: 'problem', text: 'The export has no bins.' }],
    ]);
    mocks.checkRateLimit.mockResolvedValue({ allowed: false, retryAfterSeconds: 60 });
    expect((await handle('POST', report))._status).toBe(429);
    expect(mocks.sendAskReport).toHaveBeenCalledTimes(1);

    mocks.checkRateLimit.mockResolvedValue({ allowed: true });
    mocks.sendAskReport.mockResolvedValueOnce(false);
    expect((await handle('POST', report))._status).toBe(503);
  });

  it('gives the app door its own switch, cap and limit', async () => {
    const app = { ...question, door: 'app', page: 'app/layout' };
    expect((await handle('GET', undefined, {}, { door: 'app' }))._body).toEqual({
      enabled: false,
      resting: false,
    });
    expect((await handle('POST', app))._status).toBe(503);
    vi.stubEnv('APP_ASSISTANT_ENABLED', 'true');
    vi.stubEnv('APP_ASSISTANT_DAILY_CAP_USD', '2');
    const get = vi.fn((key: string) => Promise.resolve(key.startsWith('appAsk:') ? '2.5' : '0'));
    mocks.getRedis.mockReturnValue({ get });
    expect((await handle('GET', undefined, {}, { door: 'app' }))._body).toEqual({
      enabled: true,
      resting: true,
      backAt: expect.stringMatching(/T00:00:00\.000Z$/) as unknown,
    });
    expect((await handle('GET'))._body).toEqual({ enabled: true, resting: false });
    // A thumb from the app passes the app switch, with the docs switch off.
    vi.stubEnv('DOCS_ASSISTANT_ENABLED', 'false');
    const thumb = {
      op: 'feedback',
      door: 'app',
      sessionId: 'abc12345-tab',
      traceId: '3f2b8c1e-5d4a-4c3b-9a2e-1f0e9d8c7b6a',
      value: 1,
    };
    expect((await handle('POST', thumb))._status).toBe(204);
    expect((await handle('POST', { ...thumb, door: undefined }))._status).toBe(503);
    mocks.checkRateLimit.mockResolvedValue({ allowed: false, retryAfterSeconds: 60 });
    expect((await handle('POST', app))._status).toBe(429);
    expect(mocks.checkRateLimit).toHaveBeenLastCalledWith('203.0.113.1', 'app.ask');
  });

  it('takes a photo of up to 3 MB on the app door only, with the turns beside it under 512 KiB', async () => {
    vi.stubEnv('APP_ASSISTANT_ENABLED', 'true');
    mocks.checkRateLimit.mockResolvedValue({ allowed: false, retryAfterSeconds: 60 });
    const app = { ...question, door: 'app', page: 'app/layout' };
    const photo = { mediaType: 'image/jpeg', data: 'A'.repeat(2_000_000) };
    const padding = 'x'.repeat(600 * 1024);
    expect((await handle('POST', { ...app, photo }))._status).toBe(429);
    expect((await handle('POST', { ...question, photo }))._status).toBe(413);
    expect((await handle('POST', { ...app, photo, padding }))._status).toBe(413);
    expect((await handle('POST', { ...app, padding }))._status).toBe(413);
    const huge = { ...photo, data: 'A'.repeat(3_200_000) };
    expect((await handle('POST', { ...app, photo: huge }))._status).toBe(413);
  });

  it('answers other methods with 405', async () => {
    expect((await handle('DELETE'))._status).toBe(405);
  });

  describe('staff mode', () => {
    const STAFF = 'a'.repeat(32);
    const app = { ...question, door: 'app', page: 'app/layout' };
    const requests: readonly [string, unknown, Record<string, string>][] = [
      ['GET', undefined, { door: 'app' }],
      ['POST', app, {}],
      ['POST', { ...app, op: 'resume', pending: {}, results: [] }, {}],
      ['POST', { ...app, op: 'compact' }, {}],
      ['POST', { op: 'feedback', door: 'app', sessionId: 'abc12345-tab', value: 1 }, {}],
    ];
    const session = (userId: string, expiresAt: number) =>
      JSON.stringify({ userId, provider: 'google', createdAt: 0, expiresAt });

    async function responses(headers: Record<string, string> = {}, extra: object = {}) {
      const seen: unknown[] = [];
      for (const [method, body, query] of requests) {
        const sent = body === undefined ? undefined : { ...body, ...extra };
        const res = await handle(method, sent, headers, query);
        seen.push({ status: res._status, body: res._body, headers: res._headers });
      }
      return seen;
    }
    const cookie = (token: string) => ({ cookie: `__Host-gflt_session=${token}` });

    beforeEach(() => {
      vi.stubEnv('APP_ASSISTANT_STAFF', `${'b'.repeat(32)},${STAFF}`);
      const sessions: Record<string, string> = {
        'session:staff-token': session(STAFF, Date.now() + 60_000),
        'session:other-token': session('c'.repeat(32), Date.now() + 60_000),
        'session:old-token': session(STAFF, Date.now() - 1),
      };
      mocks.getRedis.mockReturnValue({
        get: (key: string) => Promise.resolve(sessions[key] ?? '0'),
      });
    });

    it('answers everyone else exactly as a door that is off, whatever the request claims', async () => {
      vi.stubEnv('APP_ASSISTANT_ENABLED', '');
      const off = await responses(cookie('staff-token'));
      expect(off[0]).toMatchObject({ status: 200, body: { enabled: false, resting: false } });
      expect(off[1]).toMatchObject({ status: 503 });
      vi.stubEnv('APP_ASSISTANT_ENABLED', 'staff');
      expect(await responses()).toEqual(off);
      expect(await responses(cookie('other-token'))).toEqual(off);
      expect(await responses(cookie('forged-token'))).toEqual(off);
      expect(await responses(cookie('%'))).toEqual(off);
      expect(await responses(cookie('old-token'))).toEqual(off);
      expect(await responses({ 'x-user-id': STAFF }, { staff: true, userId: STAFF })).toEqual(off);
      vi.stubEnv('APP_ASSISTANT_STAFF', '');
      expect(await responses(cookie('staff-token'))).toEqual(off);
      expect(mocks.checkRateLimit).not.toHaveBeenCalled();
    });

    it("rests everyone else at the day's share of the month, and never a staff account", async () => {
      vi.stubEnv('APP_ASSISTANT_ENABLED', 'true');
      vi.stubEnv('ASK_AI_MONTHLY_BUDGET_USD', '300');
      const day = new Date().toISOString().slice(0, 10);
      // 291 spent before today leaves 9, and today's 9 uses all of the day's share.
      const spent: Record<string, string> = {
        'session:staff-token': session(STAFF, Date.now() + 60_000),
        [`appAsk:spend:${day}`]: '9',
        [`askAi:spend:${day.slice(0, 7)}`]: '300',
      };
      mocks.getRedis.mockReturnValue({ get: (key: string) => Promise.resolve(spent[key] ?? null) });
      const back = expect.stringMatching(/T00:00:00\.000Z$/) as unknown;
      expect((await handle('GET', undefined, {}, { door: 'app' }))._body).toEqual({
        enabled: true,
        resting: true,
        backAt: back,
      });
      // The share is for both doors together.
      expect((await handle('GET'))._body).toEqual({ enabled: true, resting: true, backAt: back });
      const res = await handle('POST', app);
      expect(res._status).toBe(429);
      expect(res._body).toMatchObject({ code: 'RESTING', backAt: back });
      expect(
        (await handle('GET', undefined, cookie('staff-token'), { door: 'app' }))._body
      ).toEqual({ enabled: true, resting: false });
      // The ask goes past the gate; this fake has no corpus to answer it from.
      const staffAsk = await handle('POST', app, cookie('staff-token'));
      expect(staffAsk._status).not.toBe(429);
    });

    it("opens to a listed session, with the door's own limit and cap", async () => {
      vi.stubEnv('APP_ASSISTANT_ENABLED', 'staff');
      expect(
        (await handle('GET', undefined, cookie('staff-token'), { door: 'app' }))._body
      ).toEqual({ enabled: true, resting: false });
      mocks.checkRateLimit.mockResolvedValue({ allowed: false, retryAfterSeconds: 60 });
      expect((await handle('POST', app, cookie('staff-token')))._status).toBe(429);
      expect(mocks.checkRateLimit).toHaveBeenLastCalledWith('203.0.113.1', 'app.ask');
      vi.stubEnv('APP_ASSISTANT_DAILY_CAP_USD', '2');
      const spent = session(STAFF, Date.now() + 60_000);
      const get = (key: string) =>
        Promise.resolve(
          key === 'session:staff-token' ? spent : key.startsWith('appAsk:') ? '2.5' : '0'
        );
      mocks.getRedis.mockReturnValue({ get });
      expect(
        (await handle('GET', undefined, cookie('staff-token'), { door: 'app' }))._body
      ).toEqual({
        enabled: true,
        resting: true,
        backAt: expect.stringMatching(/T00:00:00\.000Z$/) as unknown,
      });
    });
  });
});
