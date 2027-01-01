import type { VercelRequest, VercelResponse } from '@vercel/node';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { jpegFile } from '../src/shared/photo/testing/photoFixtures.js';
import type * as DayLimits from './_lib/docsAsk/dayLimits.js';
import type * as TraceModule from './_lib/photoTrace/trace.js';
import { freeTracesSchema } from './_lib/agent/index.js';
import { readPhoto } from './_lib/docsAsk/photo.js';
import { issueTicket } from './_lib/photoTrace/ticket.js';
import { traceCeilingUsd } from './_lib/photoTrace/trace.js';
import handler from './photo-trace.js';

const mocks = vi.hoisted(() => ({
  access: vi.fn(),
  staffAccount: vi.fn(),
  originAllowed: vi.fn(),
  checkRateLimit: vi.fn(),
  openLevels: vi.fn(),
  admit: vi.fn(),
  payerOf: vi.fn(),
  creditStatus: vi.fn(),
  spareFor: vi.fn(),
  roundBudget: vi.fn(),
  tracePhoto: vi.fn(),
  capture: vi.fn(),
  clientIp: vi.fn(),
  allowancePayer: vi.fn(),
  resumedAllowance: vi.fn(),
  allowanceUsed: vi.fn(),
  supporterField: vi.fn(),
  takeTrace: vi.fn(),
  freeTracesLeft: vi.fn(),
}));

vi.mock('@anthropic-ai/sdk', () => ({ default: vi.fn(function Fake() {}) }));
vi.mock('./_lib/photoTrace/access.js', () => ({ photoTraceAccess: mocks.access }));
vi.mock('./_lib/docsAsk/access.js', () => ({ staffAccount: mocks.staffAccount }));
vi.mock('./_lib/docsAsk/origin.js', () => ({ originAllowed: mocks.originAllowed }));
vi.mock('./_lib/rateLimit.js', () => ({
  checkRateLimit: mocks.checkRateLimit,
  getClientIP: mocks.clientIp,
  getRedis: () => null,
}));
vi.mock('./_lib/docsAsk/dayLimits.js', async (importOriginal) => ({
  ...(await importOriginal<typeof DayLimits>()),
  openLevels: mocks.openLevels,
  admit: mocks.admit,
  questionsADay: () => 15,
}));
vi.mock('./_lib/docsAsk/paid.js', () => ({
  payerOf: mocks.payerOf,
  creditStatus: mocks.creditStatus,
}));
vi.mock('./_lib/docsAsk/allowance.js', () => ({
  allowancePayer: mocks.allowancePayer,
  resumedAllowance: mocks.resumedAllowance,
  allowanceUsedBody: mocks.allowanceUsed,
  supporterField: mocks.supporterField,
}));
vi.mock('./_lib/photoTrace/freeTraces.js', () => ({
  takeTrace: mocks.takeTrace,
  freeTracesLeft: mocks.freeTracesLeft,
}));
vi.mock('./_lib/docsAsk/spare.js', () => ({ spareFor: mocks.spareFor }));
vi.mock('./_lib/docsAsk/budget.js', () => ({ roundBudget: mocks.roundBudget }));
vi.mock('./_lib/photoTrace/trace.js', async (importOriginal) => ({
  ...(await importOriginal<typeof TraceModule>()),
  tracePhoto: mocks.tracePhoto,
}));
vi.mock('./_lib/serverEvents.js', () => ({ captureServerEvent: mocks.capture }));

const PHOTO = {
  mediaType: 'image/jpeg' as const,
  data: Buffer.from(jpegFile(640, 480)).toString('base64'),
};
const TOOL = {
  name: 'Scoop',
  outline: [
    [100, 100],
    [300, 100],
    [300, 300],
  ],
  holes: [],
};
const CALL = {
  spanId: 'span',
  model: 'claude-sonnet-5-6',
  inputTokens: 3000,
  outputTokens: 900,
  costUsd: 0.02,
  latencySeconds: 9,
  stopReason: 'end_turn',
  spare: false,
};
const found = { ok: true, trace: { tools: [TOOL], scale: null }, call: CALL };
const empty = { ok: true, trace: { tools: [], scale: null }, call: CALL };

function call(over: { method?: string; body?: unknown; type?: string; length?: number } = {}) {
  const body = 'body' in over ? over.body : { photo: PHOTO };
  const req = {
    method: over.method ?? 'POST',
    headers: {
      'content-type': over.type ?? 'application/json',
      'content-length': String(over.length ?? JSON.stringify(body ?? '').length),
    },
    body,
    query: {},
  } as unknown as VercelRequest;
  const seen: { status: number; body: unknown; headers: Record<string, string> } = {
    status: 0,
    body: undefined,
    headers: {},
  };
  const res = {
    status(code: number) {
      seen.status = code;
      return res;
    },
    json(value: unknown) {
      seen.body = value;
      return res;
    },
    setHeader(name: string, value: string) {
      seen.headers[name] = value;
      return res;
    },
  } as unknown as VercelResponse;
  return handler(req, res).then(() => seen);
}

function freeAdmit() {
  const giveBack = vi.fn(() => Promise.resolve());
  mocks.admit.mockResolvedValue({ giveBack });
  return giveBack;
}

function paidAdmit() {
  const settle = vi.fn((end: string) => Promise.resolve(end === 'used' ? 1 : 0));
  const paid = { id: 'paid-trace-id', credits: 1, by: 'tag', settle };
  mocks.payerOf.mockResolvedValue({ take: vi.fn() });
  mocks.admit.mockResolvedValue({ paid });
  return settle;
}

describe('/api/photo-trace', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.access.mockResolvedValue('everyone');
    mocks.clientIp.mockReturnValue('203.0.113.1');
    mocks.staffAccount.mockResolvedValue(false);
    mocks.originAllowed.mockReturnValue(true);
    mocks.checkRateLimit.mockResolvedValue({ allowed: true });
    mocks.openLevels.mockResolvedValue(['standard']);
    mocks.payerOf.mockResolvedValue(null);
    mocks.creditStatus.mockResolvedValue({});
    mocks.spareFor.mockResolvedValue(null);
    mocks.roundBudget.mockImplementation((pool: string) => ({ pool }));
    mocks.tracePhoto.mockResolvedValue(found);
    mocks.allowancePayer.mockResolvedValue(null);
  });
  afterEach(() => vi.unstubAllEnvs());

  it('tells whether the trace is on, and takes no other method', async () => {
    expect(await call({ method: 'GET' })).toMatchObject({ status: 200, body: { enabled: true } });
    mocks.access.mockResolvedValue('closed');
    const off = await call({ method: 'GET' });
    expect(off).toMatchObject({ status: 200, body: { enabled: false } });
    expect(off.headers['Cache-Control']).toBe('no-store');
    expect((await call({ method: 'DELETE' })).status).toBe(405);
  });

  it('answers 503 while the switch is off, before any other gate', async () => {
    mocks.access.mockResolvedValue('closed');
    expect((await call()).status).toBe(503);
    expect(mocks.checkRateLimit).not.toHaveBeenCalled();
    expect(mocks.admit).not.toHaveBeenCalled();
  });

  it('refuses a wrong origin, another content type, a rate limit and a bad body', async () => {
    mocks.originAllowed.mockReturnValueOnce(false);
    expect((await call()).status).toBe(403);
    expect((await call({ type: 'text/plain' })).status).toBe(415);
    mocks.checkRateLimit.mockResolvedValueOnce({ allowed: false, retryAfterSeconds: 60 });
    expect((await call()).status).toBe(429);
    for (const body of [
      undefined,
      {},
      { photo: { ...PHOTO, mediaType: 'image/png' } },
      { photo: { mediaType: 'image/jpeg', data: 'QUJD' } },
      { photo: PHOTO, credits: -1 },
      { photo: PHOTO, credits: 1.5 },
      { photo: PHOTO, extra: true },
    ]) {
      expect((await call({ body })).status).toBe(400);
    }
    expect(mocks.admit).not.toHaveBeenCalled();
    expect(mocks.tracePhoto).not.toHaveBeenCalled();
  });

  it('traces on a free question, from the spare account first and then the app budget', async () => {
    const giveBack = freeAdmit();
    const spare = { client: {}, budget: {}, failed: vi.fn() };
    mocks.spareFor.mockResolvedValue(spare);
    const reply = await call();
    expect(reply.status).toBe(200);
    expect(reply.headers['Cache-Control']).toBe('no-store');
    expect(reply.body).toMatchObject({ tools: [TOOL], scale: null, credits: 0 });
    expect((reply.body as { traceId: string }).traceId).toMatch(/^[0-9a-f-]{36}$/);
    expect(mocks.openLevels).toHaveBeenCalledWith('app', null, true);
    expect(mocks.admit).toHaveBeenCalledWith(expect.anything(), null, ['standard'], null);
    const accounts = mocks.tracePhoto.mock.calls[0]?.[0] as { budget: unknown }[];
    expect(accounts).toHaveLength(2);
    expect(accounts[0]).toBe(spare);
    expect(accounts[1]?.budget).toEqual({ pool: 'app' });
    expect(giveBack).not.toHaveBeenCalled();
  });

  it('does not pace a staff account', async () => {
    freeAdmit();
    mocks.staffAccount.mockResolvedValue(true);
    await call();
    expect(mocks.openLevels).toHaveBeenCalledWith('app', null, false);
    expect(mocks.roundBudget).toHaveBeenCalledWith('app', false, expect.any(Function));
  });

  it('spends the agreed credit from the paid budget alone, and names the hold as the trace', async () => {
    const settle = paidAdmit();
    const reply = await call({ body: { photo: PHOTO, credits: 1 } });
    expect(mocks.payerOf).toHaveBeenCalledWith(expect.anything(), 'app', { credits: 1 }, true);
    expect(reply.body).toMatchObject({ traceId: 'paid-trace-id', credits: 1 });
    const accounts = mocks.tracePhoto.mock.calls[0]?.[0] as { budget: unknown }[];
    expect(accounts.map((account) => account.budget)).toEqual([{ pool: 'paid' }]);
    expect(mocks.roundBudget).toHaveBeenCalledWith('paid', true, traceCeilingUsd);
    expect(mocks.spareFor).not.toHaveBeenCalled();
    expect(settle).toHaveBeenCalledWith('used');
  });

  it('gives the question back for a photo with no tool, but only while the day allows', async () => {
    const giveBack = freeAdmit();
    mocks.tracePhoto.mockResolvedValue(empty);
    expect(await call()).toMatchObject({ status: 200, body: { tools: [], credits: 0 } });
    expect(mocks.checkRateLimit).toHaveBeenCalledWith('203.0.113.1', 'app.photoTraceEmpty');
    expect(giveBack).toHaveBeenCalledTimes(1);

    mocks.checkRateLimit.mockImplementation((_ip: string, bucket: string) =>
      Promise.resolve({ allowed: bucket !== 'app.photoTraceEmpty' })
    );
    expect((await call()).status).toBe(200);
    expect(giveBack).toHaveBeenCalledTimes(1);
  });

  it('says what a failed trace cost, and nothing for one that cost nothing', async () => {
    const settle = paidAdmit();
    settle.mockResolvedValue(1);
    mocks.tracePhoto.mockResolvedValue({ ok: false, reason: 'failed' });
    const charged = await call({ body: { photo: PHOTO, credits: 1 } });
    expect(charged).toMatchObject({ status: 502, body: { charged: 1 } });

    settle.mockResolvedValue(0);
    expect((await call({ body: { photo: PHOTO, credits: 1 } })).body).not.toHaveProperty('charged');
    freeAdmit();
    expect((await call()).body).not.toHaveProperty('charged');
  });

  it('ends a paid trace with no tool as a dropped one, which the ledger frees a few times a day', async () => {
    const settle = paidAdmit();
    mocks.tracePhoto.mockResolvedValue(empty);
    const reply = await call({ body: { photo: PHOTO, credits: 1 } });
    expect(settle).toHaveBeenCalledWith('dropped');
    expect(reply.body).toMatchObject({ tools: [], credits: 0 });
  });

  it('gives everything back when no call was charged', async () => {
    const giveBack = freeAdmit();
    mocks.tracePhoto.mockResolvedValue({ ok: false, reason: 'failed' });
    expect((await call()).status).toBe(502);
    expect(giveBack).toHaveBeenCalledTimes(1);
    expect(mocks.checkRateLimit).not.toHaveBeenCalledWith('203.0.113.1', 'app.photoTraceEmpty');

    const settle = paidAdmit();
    mocks.tracePhoto.mockResolvedValue({ ok: false, reason: 'resting' });
    expect(await call({ body: { photo: PHOTO, credits: 1 } })).toMatchObject({
      status: 429,
      body: { code: 'RESTING' },
    });
    expect(settle).toHaveBeenCalledWith('failed');

    mocks.tracePhoto.mockRejectedValue(new Error('boom'));
    expect((await call({ body: { photo: PHOTO, credits: 1 } })).status).toBe(500);
    expect(settle).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['with no usable reply', { ok: false, reason: 'failed', call: CALL }],
    ['that broke', { ok: false, reason: 'failed', charged: true }],
  ])('holds a charged call %s to the same daily count as an empty photo', async (_name, traced) => {
    const giveBack = freeAdmit();
    mocks.tracePhoto.mockResolvedValue(traced);
    mocks.checkRateLimit.mockImplementation((_ip: string, bucket: string) =>
      Promise.resolve({ allowed: bucket !== 'app.photoTraceEmpty' })
    );
    expect((await call()).status).toBe(502);
    expect(giveBack).not.toHaveBeenCalled();

    const settle = paidAdmit();
    expect((await call({ body: { photo: PHOTO, credits: 1 } })).status).toBe(502);
    expect(settle).toHaveBeenCalledWith('dropped');
  });

  it("counts the give-backs on the address group, as the asker's day does", async () => {
    freeAdmit();
    mocks.tracePhoto.mockResolvedValue(empty);
    mocks.clientIp.mockReturnValue('2001:db8:1:2:aaaa:bbbb:cccc:dddd');
    await call();
    const first = mocks.checkRateLimit.mock.calls.find(
      ([, bucket]) => bucket === 'app.photoTraceEmpty'
    );
    mocks.checkRateLimit.mockClear();
    mocks.clientIp.mockReturnValue('2001:db8:1:2:1111:2222:3333:4444');
    await call();
    const second = mocks.checkRateLimit.mock.calls.find(
      ([, bucket]) => bucket === 'app.photoTraceEmpty'
    );
    expect(first?.[0]).toBe(second?.[0]);
  });

  it('keeps a good trace when the credits do not settle', async () => {
    const settle = paidAdmit();
    settle.mockRejectedValue(new Error('redis timeout'));
    const reply = await call({ body: { photo: PHOTO, credits: 1 } });
    expect(reply).toMatchObject({ status: 200, body: { tools: [TOOL], credits: 0 } });
  });

  it('gives the question back when an account cannot be set up', async () => {
    const giveBack = freeAdmit();
    mocks.spareFor.mockRejectedValue(new Error('redis down'));
    expect((await call()).status).toBe(500);
    expect(giveBack).toHaveBeenCalledTimes(1);
    expect(mocks.tracePhoto).not.toHaveBeenCalled();
  });

  it('refuses a body past the size of one photo', async () => {
    expect((await call({ length: 3 * 1024 * 1024 })).status).toBe(413);
    expect(mocks.admit).not.toHaveBeenCalled();
  });

  it('rests when no money is free and nobody pays', async () => {
    mocks.openLevels.mockResolvedValue([]);
    expect(await call()).toMatchObject({ status: 429, body: { code: 'RESTING' } });
    mocks.payerOf.mockResolvedValue('resting');
    expect(await call()).toMatchObject({ status: 429, body: { code: 'RESTING' } });
    expect(mocks.admit).not.toHaveBeenCalled();
  });

  it('names the reason when the day has no question left', async () => {
    mocks.admit.mockResolvedValue(null);
    expect(await call()).toMatchObject({ status: 429, body: { code: 'DAILY_LIMIT' } });
    mocks.payerOf.mockResolvedValue({ take: vi.fn() });
    expect(await call({ body: { photo: PHOTO, credits: 1 } })).toMatchObject({
      status: 402,
      body: { code: 'NO_CREDITS' },
    });
    expect(mocks.tracePhoto).not.toHaveBeenCalled();
  });

  it('says with a refusal what credits the account has, so the window can offer one', async () => {
    const credits = { onSale: true, left: 4, open: true };
    mocks.creditStatus.mockResolvedValue({ credits });
    mocks.admit.mockResolvedValue(null);
    expect((await call()).body).toMatchObject({ code: 'DAILY_LIMIT', credits });

    mocks.openLevels.mockResolvedValue([]);
    expect((await call()).body).toMatchObject({ code: 'RESTING', credits });

    mocks.payerOf.mockResolvedValue({ take: vi.fn() });
    expect((await call({ body: { photo: PHOTO, credits: 1 } })).body).toMatchObject({
      code: 'NO_CREDITS',
      credits,
    });
    expect(mocks.creditStatus).toHaveBeenCalledWith(expect.anything(), true);
  });

  it('keeps the fields of a refusal as they were, and asks for no credits on a trace that works', async () => {
    mocks.creditStatus.mockResolvedValue({ credits: { onSale: true, left: 4, open: true } });
    mocks.admit.mockResolvedValue(null);
    const { body } = await call();
    expect(body).toMatchObject({ error: 'Too many questions today', limit: 15 });
    expect(typeof (body as { backAt?: unknown }).backAt).toBe('string');

    mocks.creditStatus.mockClear();
    freeAdmit();
    expect((await call()).status).toBe(200);
    expect(mocks.creditStatus).not.toHaveBeenCalled();
  });

  it('asks about the credits of staff with no pacing, as it admits them', async () => {
    mocks.staffAccount.mockResolvedValue(true);
    mocks.admit.mockResolvedValue(null);
    await call();
    expect(mocks.creditStatus).toHaveBeenCalledWith(expect.anything(), false);
  });

  it('still refuses with its reason when the credits cannot be read', async () => {
    mocks.creditStatus.mockRejectedValue(new Error('redis down'));
    mocks.admit.mockResolvedValue(null);
    const reply = await call();
    expect(reply).toMatchObject({ status: 429, body: { code: 'DAILY_LIMIT' } });
    expect(reply.body).not.toHaveProperty('credits');
  });

  it('says what credits the account has when a free trace found the budget resting', async () => {
    const credits = { onSale: true, left: 4, open: true };
    mocks.creditStatus.mockResolvedValue({ credits });
    freeAdmit();
    mocks.tracePhoto.mockResolvedValue({ ok: false, reason: 'resting' });
    expect((await call()).body).toMatchObject({ code: 'RESTING', credits });

    paidAdmit();
    expect((await call({ body: { photo: PHOTO, credits: 1 } })).body).not.toHaveProperty('credits');
  });

  it('leaves the credits out of a refusal for a reader whom they do not concern', async () => {
    mocks.admit.mockResolvedValue(null);
    expect((await call()).body).not.toHaveProperty('credits');
  });

  it('sends a trace event with counts and no photo, only when the maker allows analytics', async () => {
    freeAdmit();
    await call();
    expect(mocks.capture).not.toHaveBeenCalled();
    await call({ body: { photo: PHOTO, analytics: true } });
    expect(mocks.capture.mock.calls.map(([event]) => event as string)).toEqual([
      '$ai_generation',
      '$ai_trace',
    ]);
    const sent = JSON.stringify(mocks.capture.mock.calls);
    expect(sent).not.toContain(PHOTO.data.slice(0, 40));
    expect(sent).not.toContain('Scoop');
    expect(mocks.capture.mock.calls[1]?.[2]).toMatchObject({
      $ai_span_name: 'photo-trace',
      photo_trace_end: 'used',
      photo_trace_tools: 1,
    });
  });

  describe('with AI_ECONOMY=v2', () => {
    const NONE = { left: 0, backAt: '2027-01-01T00:00:00.000Z' };
    const PASS = { until: '2027-01-30T00:00:00.000Z' };
    const paidPool = { pool: 'paid' };
    const metered = { pool: 'paid', metered: true };
    const budgets = (): unknown[] =>
      (mocks.tracePhoto.mock.calls[0]?.[0] as { budget: unknown }[]).map(({ budget }) => budget);
    const allowance = () => {
      const settle = vi.fn(() => Promise.resolve(0));
      const meter = vi.fn(() => metered);
      const take = vi.fn(() =>
        Promise.resolve({ id: 'own', credits: 0, by: 'tag', settle, meter })
      );
      mocks.allowancePayer.mockResolvedValue({ take });
      mocks.supporterField.mockResolvedValue({ supporter: PASS });
      return { settle, meter, take };
    };
    const free = () => {
      const giveBack = vi.fn(() => Promise.resolve());
      mocks.takeTrace.mockResolvedValue(giveBack);
      return giveBack;
    };

    beforeEach(() => {
      vi.stubEnv('AI_ECONOMY', 'v2');
      mocks.supporterField.mockResolvedValue({ supporter: null });
      mocks.takeTrace.mockResolvedValue(null);
      mocks.freeTracesLeft.mockResolvedValue({ left: 2, backAt: null });
    });

    it('counts a free trace apart from the questions, and says what is left', async () => {
      const giveBack = free();
      const { status, body } = await call();
      expect(status).toBe(200);
      expect(body).toMatchObject({ credits: 0, supporter: null });
      const { freeTraces } = body as { freeTraces: unknown };
      expect(freeTracesSchema.parse(freeTraces)).toEqual({ left: 2, backAt: null });
      expect(mocks.supporterField).toHaveBeenCalledWith(expect.anything(), 'trace');
      expect(mocks.admit).not.toHaveBeenCalled();
      expect(budgets()).toEqual([{ pool: 'app' }]);
      expect(giveBack).not.toHaveBeenCalled();
    });

    it('says in its status what is left, and nothing while it is off', async () => {
      expect((await call({ method: 'GET' })).body).toEqual({
        enabled: true,
        supporter: null,
        freeTraces: { left: 2, backAt: null },
      });
      mocks.freeTracesLeft.mockResolvedValue(null);
      expect((await call({ method: 'GET' })).body).toEqual({ enabled: true, supporter: null });
      mocks.access.mockResolvedValue('closed');
      expect((await call({ method: 'GET' })).body).toEqual({ enabled: false });
    });

    it('names in its status the credits that an account still holds', async () => {
      const credits = { onSale: false, left: 3, open: true };
      mocks.creditStatus.mockResolvedValue({ credits });
      expect((await call({ method: 'GET' })).body).toMatchObject({ enabled: true, credits });
      mocks.creditStatus.mockRejectedValue(new Error('redis is down'));
      expect((await call({ method: 'GET' })).body).not.toHaveProperty('credits');
    });

    it('refuses with a code and the time of the next free trace', async () => {
      mocks.freeTracesLeft.mockResolvedValue(NONE);
      const { status, body } = await call();
      expect(status).toBe(429);
      expect(body).toMatchObject({
        code: 'DAILY_LIMIT',
        limit: 1,
        backAt: expect.any(String),
        freeTraces: NONE,
        supporter: null,
      });
      expect(mocks.tracePhoto).not.toHaveBeenCalled();
    });

    it.each([
      ['failed', { ok: false, reason: 'failed' }, 502],
      ['found no tool', empty, 200],
    ])('gives the free trace back when it %s', async (_name, traced, status) => {
      const giveBack = free();
      mocks.tracePhoto.mockResolvedValue(traced);
      const reply = await call();
      expect(reply.status).toBe(status);
      expect(reply.body).toHaveProperty('freeTraces');
      expect(giveBack).toHaveBeenCalledTimes(1);
    });

    it('uses the free trace of a Supporter first, and leaves the allowance alone', async () => {
      const { take, settle } = allowance();
      const giveBack = free();
      const { status, body } = await call();
      expect(status).toBe(200);
      expect(body).toMatchObject({ credits: 0, supporter: PASS, freeTraces: { left: 2 } });
      expect(take).not.toHaveBeenCalled();
      expect(settle).not.toHaveBeenCalled();
      expect(budgets()).toEqual([{ pool: 'app' }]);
      // A free trace that failed goes back to the free ones, not to the allowance.
      mocks.tracePhoto.mockResolvedValue({ ok: false, reason: 'failed' });
      await call();
      expect(giveBack).toHaveBeenCalledTimes(1);
      expect(take).not.toHaveBeenCalled();
    });

    it.each([
      ['no free trace is left', () => mocks.takeTrace.mockResolvedValue(null)],
      ['the free money rests', () => mocks.openLevels.mockResolvedValue([])],
    ])(
      'takes the cost of a trace of a Supporter from the allowance when %s',
      async (_name, set) => {
        const { settle, meter, take } = allowance();
        set();
        const { status, body } = await call();
        expect(status).toBe(200);
        expect(body).toMatchObject({ traceId: 'own', credits: 0, supporter: PASS });
        expect(take).toHaveBeenCalledWith('trace');
        expect(meter).toHaveBeenCalledWith(paidPool);
        expect(budgets()).toEqual([metered]);
        expect(settle).toHaveBeenCalledTimes(1);
      }
    );

    it('says what is left also when the paid budget refuses the trace of a Supporter', async () => {
      const { settle } = allowance();
      mocks.openLevels.mockResolvedValue([]);
      mocks.tracePhoto.mockResolvedValue({ ok: false, reason: 'resting' });
      const { status, body } = await call();
      expect(status).toBe(429);
      expect(body).toMatchObject({
        code: 'RESTING',
        supporter: PASS,
        freeTraces: { left: 2, backAt: null },
      });
      expect(settle).toHaveBeenCalledWith('failed');
    });

    it('refuses a Supporter only when neither a free trace nor the allowance covers one', async () => {
      const { take } = allowance();
      take.mockResolvedValue(null as never);
      expect((await call()).body).toMatchObject({ code: 'DAILY_LIMIT', supporter: PASS });
      expect(take).toHaveBeenCalledWith('trace');
      mocks.openLevels.mockResolvedValue([]);
      expect((await call()).body).toMatchObject({ code: 'RESTING', supporter: PASS });
    });

    it('uses a credit that is left only after the free traces, and as agreed', async () => {
      const settle = paidAdmit();
      const paid = { id: 'credit', credits: 1, by: 'tag', settle };
      mocks.payerOf.mockResolvedValue({ take: () => Promise.resolve(paid) });
      free();
      expect((await call({ body: { photo: PHOTO, credits: 1 } })).body).toMatchObject({
        credits: 0,
      });
      mocks.takeTrace.mockResolvedValue(null);
      expect((await call({ body: { photo: PHOTO, credits: 1 } })).body).toMatchObject({
        traceId: 'credit',
        credits: 1,
      });
    });

    it('keeps a good trace when the count cannot be read', async () => {
      free();
      mocks.freeTracesLeft.mockRejectedValue(new Error('redis down'));
      const { status, body } = await call();
      expect(status).toBe(200);
      expect(body).not.toHaveProperty('freeTraces');
    });

    describe('for a question that an allowance pays for', () => {
      const by = 'a'.repeat(64);
      let turn = 0;
      const issue = () => {
        vi.stubEnv('TOKEN_SALT', 'salt');
        const sha256 = readPhoto(PHOTO)?.sha256 ?? '';
        const ticket = issueTicket({ sha256, turn: `own-${++turn}`, paid: true, by });
        if (ticket === null) throw new Error('no ticket');
        return ticket;
      };
      const send = (ticket: unknown) => call({ body: { photo: PHOTO, ticket } });

      it('holds the cost of the trace, charges it and settles', async () => {
        const { settle, take } = allowance();
        mocks.resumedAllowance.mockResolvedValue({ take });
        const ticket = issue();
        expect((await send(ticket)).status).toBe(200);
        const paid = { id: ticket.turn, by, credits: 0, allowance: true };
        expect(mocks.resumedAllowance).toHaveBeenCalledWith(expect.anything(), paid);
        expect(take).toHaveBeenCalledWith('trace');
        expect(budgets()).toEqual([metered]);
        expect(settle).toHaveBeenCalledTimes(1);
        // One trace a question: a second try takes no hold.
        expect((await send(ticket)).status).toBe(409);
        expect(take).toHaveBeenCalledTimes(1);
      });

      it('settles when the trace throws', async () => {
        const { settle, take } = allowance();
        mocks.resumedAllowance.mockResolvedValue({ take });
        mocks.tracePhoto.mockRejectedValueOnce(new Error('boom'));
        expect((await send(issue())).status).toBe(500);
        expect(settle).toHaveBeenCalledTimes(1);
      });

      it('refuses when the allowance does not cover it, and keeps the ticket for later', async () => {
        const { take } = allowance();
        mocks.resumedAllowance.mockResolvedValue({ take });
        const refusal = { code: 'ALLOWANCE_USED', supporter: PASS };
        mocks.allowanceUsed.mockResolvedValue(refusal);
        take.mockResolvedValueOnce(null as never);
        const ticket = issue();
        expect(await send(ticket)).toMatchObject({ status: 429, body: refusal });
        expect(mocks.tracePhoto).not.toHaveBeenCalled();
        expect((await send(ticket)).status).toBe(200);
      });

      it('traces for no other account', async () => {
        mocks.resumedAllowance.mockResolvedValue(null);
        expect((await send(issue())).status).toBe(403);
        expect(mocks.tracePhoto).not.toHaveBeenCalled();
      });
    });
  });

  describe('with the ticket of a question that waits', () => {
    const sha256 = readPhoto(PHOTO)?.sha256 ?? '';
    let turn = 0;
    const ticket = (over: { paid?: boolean; sha256?: string } = {}) => {
      vi.stubEnv('TOKEN_SALT', 'salt');
      const issued = issueTicket({
        sha256: over.sha256 ?? sha256,
        turn: `turn-${++turn}`,
        paid: over.paid ?? false,
      });
      if (issued === null) throw new Error('no ticket');
      return issued;
    };

    it('traces as part of the question, and takes no question and no credit', async () => {
      const issued = ticket();
      const reply = await call({ body: { photo: PHOTO, ticket: issued } });
      expect(reply.status).toBe(200);
      expect(reply.body).toMatchObject({ traceId: issued.turn, tools: [TOOL], credits: 0 });
      expect(mocks.admit).not.toHaveBeenCalled();
      expect(mocks.payerOf).not.toHaveBeenCalled();
      const accounts = mocks.tracePhoto.mock.calls[0]?.[0] as { budget: unknown }[];
      expect(accounts.map((account) => account.budget)).toEqual([{ pool: 'app' }]);
    });

    it('pays from the paid budget for a question that credits paid', async () => {
      mocks.openLevels.mockResolvedValue([]);
      const reply = await call({ body: { photo: PHOTO, ticket: ticket({ paid: true }) } });
      expect(reply.status).toBe(200);
      const accounts = mocks.tracePhoto.mock.calls[0]?.[0] as { budget: unknown }[];
      expect(accounts.map((account) => account.budget)).toEqual([{ pool: 'paid' }]);
      expect(mocks.spareFor).not.toHaveBeenCalled();
    });

    it('refuses a ticket of another photo, a changed one and one that does not parse', async () => {
      const other = ticket({ sha256: 'b'.repeat(64) });
      expect((await call({ body: { photo: PHOTO, ticket: other } })).status).toBe(403);
      const changed = { ...ticket(), paid: true };
      expect((await call({ body: { photo: PHOTO, ticket: changed } })).status).toBe(403);
      expect((await call({ body: { photo: PHOTO, ticket: { turn: 'x' } } })).status).toBe(400);
      expect(mocks.tracePhoto).not.toHaveBeenCalled();
    });

    it('traces one time for a question', async () => {
      const issued = ticket();
      expect((await call({ body: { photo: PHOTO, ticket: issued } })).status).toBe(200);
      const again = await call({ body: { photo: PHOTO, ticket: issued } });
      expect(again.status).toBe(409);
      expect(again.body).toMatchObject({ code: 'USED' });
      expect(mocks.tracePhoto).toHaveBeenCalledTimes(1);
    });

    it('rests with the budget, and keeps the ticket for when it is back', async () => {
      const issued = ticket();
      mocks.openLevels.mockResolvedValue([]);
      const rested = await call({ body: { photo: PHOTO, ticket: issued } });
      expect(rested.status).toBe(429);
      expect(rested.body).toMatchObject({ code: 'RESTING' });
      mocks.openLevels.mockResolvedValue(['standard']);
      expect((await call({ body: { photo: PHOTO, ticket: issued } })).status).toBe(200);
    });

    it('says that a trace failed, with no charge to name', async () => {
      mocks.tracePhoto.mockResolvedValue({ ok: false, reason: 'unusable', call: CALL });
      const reply = await call({ body: { photo: PHOTO, ticket: ticket() } });
      expect(reply.status).toBe(502);
      expect(reply.body).not.toHaveProperty('charged');
    });

    it('rests when the budget refused the call, and keeps the ticket for when it is back', async () => {
      const issued = ticket();
      mocks.tracePhoto.mockResolvedValueOnce({ ok: false, reason: 'resting' });
      const reply = await call({ body: { photo: PHOTO, ticket: issued } });
      expect(reply.status).toBe(429);
      expect(reply.body).toMatchObject({ code: 'RESTING' });
      expect((await call({ body: { photo: PHOTO, ticket: issued } })).status).toBe(200);
    });
  });
});
