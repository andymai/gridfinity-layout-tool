/**
 * What one request of a Supporter reads, through the endpoints: the session,
 * the account, the paid budget and the prices at Stripe. Redis counts its
 * reads, and the model and the ledger are stand-ins.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { jpegFile } from '../src/shared/photo/testing/photoFixtures.js';
import { getSessionCookieName } from './_lib/cookies.js';
import type * as AgentModule from './_lib/docsAsk/agent.js';
import type { AgentOptions } from './_lib/docsAsk/agent.js';
import type * as Pace from './_lib/docsAsk/pace.js';
import type * as TraceModule from './_lib/photoTrace/trace.js';
import credits from './credits.js';
import docsAsk from './docs-ask.js';
import photoTrace from './photo-trace.js';

const NOW = Date.parse('2027-01-01T12:00:00.000Z');
const DAY = 24 * 60 * 60 * 1000;

const mocks = vi.hoisted(() => ({
  values: new Map<string, string | number>(),
  reads: { session: 0, paidSpend: 0, tracesLeft: 0 },
  /** The questions of the day, on each count. */
  asked: 0,
  supporterOf: vi.fn(),
  fetch: vi.fn(),
  waitUntil: vi.fn(),
}));

vi.mock('@vercel/functions', () => ({ waitUntil: mocks.waitUntil }));
vi.mock('./_lib/rateLimit.js', () => {
  const add = (key: string, by: number): number => {
    mocks.values.set(key, Number(mocks.values.get(key) ?? 0) + by);
    return Number(mocks.values.get(key));
  };
  const redis = {
    get(key: string) {
      if (key.startsWith('session:')) mocks.reads.session += 1;
      if (key.startsWith('askAi:paid:')) mocks.reads.paidSpend += 1;
      if (key.startsWith('appAsk:person:')) return Promise.resolve(String(mocks.asked));
      return Promise.resolve(mocks.values.get(key) ?? null);
    },
    set: () => Promise.resolve('OK'),
    del: () => Promise.resolve(1),
    incrbyfloat: (key: string, by: number) => Promise.resolve(add(key, by)),
    // The free traces: three left, none taken before.
    eval(...sent: unknown[]) {
      if (sent.includes('read')) mocks.reads.tracesLeft += 1;
      return Promise.resolve([3, 0]);
    },
    multi() {
      const replies: [null, number][] = [];
      const chain = {
        incrby: (key: string, by: number) => (replies.push([null, add(key, by)]), chain),
        incrbyfloat: (key: string, by: number) => (replies.push([null, add(key, by)]), chain),
        expire: () => chain,
        exec: () => Promise.resolve(replies),
      };
      return chain;
    },
  };
  return {
    checkRateLimit: () => Promise.resolve({ allowed: true }),
    getClientIP: () => '203.0.113.1',
    getRedis: () => redis,
  };
});
vi.mock('./_lib/credits/ledger.js', () => ({
  HOLD_MS: 900_000,
  supporterOf: mocks.supporterOf,
  readCredits: () => Promise.resolve(3),
  hasTrial: () => Promise.resolve(false),
  takeAllowance: () => Promise.resolve(0),
  spendAllowance: () => Promise.resolve(0),
  addAllowance: () => Promise.resolve(0),
}));
vi.mock('./_lib/credits/kofiRewards.js', () => ({ claimKofiRewards: () => Promise.resolve(0) }));
vi.mock('./_lib/serverEvents.js', () => ({ captureServerEvent: vi.fn() }));
vi.mock('./_lib/docsAsk/traces.js', () => ({
  sendAskFeedback: vi.fn(),
  sendAskTrace: vi.fn(),
  sendAskRefusal: vi.fn(),
}));
vi.mock('./_lib/docsAsk/agent.js', async (importOriginal) => ({
  ...(await importOriginal<typeof AgentModule>()),
  runAgent: (options: AgentOptions) => {
    options.progress.generations.push({} as never);
    return Promise.resolve({
      answer: 'Done.',
      steps: [],
      links: [],
      generations: [],
      stopReason: 'end_turn',
      pending: null,
    });
  },
}));
vi.mock('./_lib/docsAsk/pace.js', async (importOriginal) => ({
  ...(await importOriginal<typeof Pace>()),
  askRests: () => Promise.resolve(false),
}));
vi.mock('./_lib/docsAsk/source.js', () => ({
  docsSource: () =>
    Promise.resolve({
      corpus: { version: 'test', map: '', pages: {} },
      english: {},
      labels: () => Promise.resolve({}),
      locale: (requested: string) => requested,
    }),
}));
vi.mock('./_lib/photoTrace/trace.js', async (importOriginal) => ({
  ...(await importOriginal<typeof TraceModule>()),
  tracePhoto: () => Promise.resolve({ ok: true, trace: { tools: [], scale: null } }),
}));

type Handler = (req: VercelRequest, res: VercelResponse) => Promise<unknown>;
type Body = Record<string, unknown>;

/** Resolves with the JSON of the answer, or with the `done` event of a stream. */
async function send(
  handler: Handler,
  method: string,
  body?: Body
): Promise<Body & { text: string }> {
  let answer: Body = {};
  let text = '';
  const res = {
    headersSent: false,
    writableEnded: false,
    status: () => res,
    json: (value: Body) => ((answer = value), (text = JSON.stringify(value)), res),
    setHeader: () => res,
    writeHead: () => ((res.headersSent = true), res),
    write(chunk: string) {
      const [, data] = /^event: done\ndata: (.*)\n\n$/s.exec(chunk) ?? [];
      if (data) answer = JSON.parse(data) as Body;
      return true;
    },
    on: () => res,
    end: () => ((res.writableEnded = true), res),
  };
  const sent = JSON.stringify(body ?? '');
  const req = {
    method,
    headers: {
      'content-type': 'application/json',
      'content-length': String(sent.length),
      cookie: `${getSessionCookieName()}=token1`,
    },
    query: { door: 'app' },
    body,
    on: vi.fn(),
  };
  await handler(req as unknown as VercelRequest, res as unknown as VercelResponse);
  return { ...answer, text };
}

const status = () => send(docsAsk, 'GET');
const question = () =>
  send(docsAsk, 'POST', {
    op: 'ask',
    door: 'app',
    sessionId: 'abc12345-tab',
    question: 'Add a bin for M3 screws.',
    page: 'app/layout',
    locale: 'en',
    level: 'standard',
    turns: [],
  });
const PHOTO = { mediaType: 'image/jpeg', data: Buffer.from(jpegFile(640, 480)).toString('base64') };
const trace = () => send(photoTrace, 'POST', { photo: PHOTO });
const offer = () => send(credits, 'GET');

const price = (): Response => Response.json({ unit_amount: 2100, currency: 'usd' });
/** Whether it settles before the next timer, which a wait for the network never does. */
const settlesSoon = (work: Promise<unknown>): Promise<boolean> =>
  Promise.race([
    work.then(() => true),
    new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 50)),
  ]);

let test = 0;

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  mocks.values.clear();
  mocks.reads.session = 0;
  mocks.reads.paidSpend = 0;
  mocks.reads.tracesLeft = 0;
  mocks.asked = 0;
  mocks.values.set(
    'session:token1',
    JSON.stringify({ userId: 'u1', provider: 'google', createdAt: NOW - DAY, expiresAt: NOW + DAY })
  );
  mocks.supporterOf.mockResolvedValue({
    until: NOW + 30 * DAY,
    allowanceMicroUsd: 1_500_000,
    capMicroUsd: 1_500_000,
  });
  mocks.fetch.mockImplementation(() => Promise.resolve(price()));
  vi.stubGlobal('fetch', mocks.fetch);
  test += 1;
  for (const [name, value] of Object.entries({
    AI_ECONOMY: 'v2',
    APP_ASSISTANT_ENABLED: 'true',
    // Another account is staff, so each request also asks whether this one is.
    APP_ASSISTANT_STAFF: 'staff1',
    ASK_AI_QUICK_SHARE: '50',
    PHOTO_TRACE_ENABLED: 'true',
    ANTHROPIC_API_KEY: 'test-key',
    VERCEL_ENV: 'preview',
    TOKEN_SALT: 'salt',
    ASK_AI_CREDITS_ENABLED: 'true',
    STRIPE_SECRET_KEY: 'sk_test',
    STRIPE_WEBHOOK_SECRET: 'whsec_test',
    // The prices stay with the module, so each test sells its own.
    STRIPE_PASS_7_PRICE_ID: `price_7_${test}`,
    STRIPE_PASS_30_PRICE_ID: `price_30_${test}`,
    STRIPE_PASS_90_PRICE_ID: `price_90_${test}`,
  })) {
    vi.stubEnv(name, value);
  }
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const quick = (standard: number, left: number): string =>
  `"quick":{"share":50,"open":true,"standardADay":5,"quickADay":50,` +
  `"left":{"standard":${standard},"quick":${left},"until":"2027-01-02T00:00:00.000Z"}}`;
const CREDITS = '"credits":{"onSale":false,"left":3,"open":true}';
const UNTIL = '"until":"2027-01-31T12:00:00.000Z"';
const USED = `${UNTIL},"boughtUntil":"2027-01-31T12:00:00.000Z","allowance":{"usedPercent":100,"left":0,"moreAt":"2027-01-01T17:36:00.000Z"}`;
const limited = (backAt: string): string =>
  `{"enabled":true,"resting":false,"limited":true,"limit":5,"backAt":"${backAt}",${quick(0, 45)},${CREDITS}`;

describe('the reads of one request', () => {
  it('reads the session once for a status of Ask AI, and the account and the paid budget once', async () => {
    const { text } = await status();
    expect(mocks.reads.session).toBe(1);
    expect(mocks.supporterOf).toHaveBeenCalledTimes(1);
    expect(mocks.reads.paidSpend).toBe(1);
    expect(text).toBe(
      `{"enabled":true,"resting":false,${quick(5, 50)},${CREDITS},"supporter":{${UNTIL}},"supporterOnSale":true}`
    );
  });

  // Each text is what the status answered before it read the account once.
  it('answers a status the same for a reader with no account', async () => {
    mocks.values.delete('session:token1');
    expect((await status()).text).toBe(
      `{"enabled":true,"resting":false,${quick(5, 50)},"supporter":null,"supporterOnSale":true}`
    );
  });

  it.each([
    ['no Supporter', null, `${limited('2027-01-02T00:00:00.000Z')},"supporter":null`],
    [
      'a Supporter with an empty allowance',
      {
        until: NOW + 30 * DAY,
        boughtUntil: NOW + 30 * DAY,
        refillRoomMicroUsd: 1_500_000,
        allowanceMicroUsd: 0,
        capMicroUsd: 1_500_000,
      },
      `${limited('2027-01-01T17:36:00.000Z')},"supporter":{${USED}}`,
    ],
  ])('answers a status the same for %s whose day is full', async (_name, supporter, expected) => {
    mocks.supporterOf.mockResolvedValue(supporter);
    mocks.asked = 5;
    expect((await status()).text).toBe(`${expected},"supporterOnSale":true}`);
  });

  it('reads the session once for a question', async () => {
    expect(await question()).toMatchObject({ supporterOnSale: true });
    expect(mocks.reads.session).toBe(1);
  });

  it('reads the session once for a trace', async () => {
    expect(await trace()).toMatchObject({ tools: [], supporterOnSale: true });
    expect(mocks.reads.session).toBe(1);
  });

  it('reads the free traces that are left while it reads the account, for the end of a trace', async () => {
    const account = await mocks.supporterOf();
    let answer = (): void => undefined;
    // The first read is of who pays, before the trace. The second is for its answer.
    mocks.supporterOf
      .mockResolvedValueOnce(account)
      .mockReturnValueOnce(new Promise((resolve) => (answer = () => resolve(account))));
    const asked = trace();
    expect(await settlesSoon(asked)).toBe(false);
    expect(mocks.reads.tracesLeft).toBe(1);
    answer();
    expect(await asked).toMatchObject({ freeTraces: { left: 3 } });
  });

  it('reads the session once for the offer, and keeps the function for no read that it awaits', async () => {
    expect(await offer()).toMatchObject({ supporterOnSale: true });
    expect(mocks.reads.session).toBe(1);
    expect(mocks.waitUntil).not.toHaveBeenCalled();
  });
});

describe('the prices at Stripe', () => {
  it.each([
    ['a status', status],
    ['the end of an answer', question],
    ['a trace', trace],
  ])('do not hold %s while Stripe is silent', async (_name, ask) => {
    mocks.fetch.mockImplementation(() => new Promise<Response>(() => undefined));
    const asked = ask();
    expect(await settlesSoon(asked)).toBe(true);
    expect(await asked).toMatchObject({ supporterOnSale: true });
    expect(mocks.fetch).toHaveBeenCalledTimes(3);
    // The host keeps the function for the read, so the next request has the prices.
    expect(mocks.waitUntil.mock.calls.some(([kept]) => kept !== asked)).toBe(true);
  });

  it('take a pass off sale once Stripe gave no price for it, and ask again after a minute', async () => {
    mocks.fetch.mockImplementation(() => Promise.reject(new Error('down')));
    expect(await status()).toMatchObject({ supporterOnSale: true });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(await status()).toMatchObject({ supporterOnSale: false });
    expect(mocks.fetch).toHaveBeenCalledTimes(3);
    mocks.fetch.mockImplementation(() => Promise.resolve(price()));
    vi.setSystemTime(NOW + 61_000);
    expect(await status()).toMatchObject({ supporterOnSale: false });
    expect(mocks.fetch).toHaveBeenCalledTimes(6);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(await status()).toMatchObject({ supporterOnSale: true });
    expect(mocks.fetch).toHaveBeenCalledTimes(6);
  });

  it('are asked once for many requests', async () => {
    await status();
    await question();
    await trace();
    expect(mocks.fetch).toHaveBeenCalledTimes(3);
  });

  it('are still awaited by the offer, which shows the amounts', async () => {
    const waiting: ((price: Response) => void)[] = [];
    mocks.fetch.mockImplementation(() => new Promise<Response>((resolve) => waiting.push(resolve)));
    const asked = offer();
    expect(await settlesSoon(asked)).toBe(false);
    for (const answer of waiting) answer(price());
    expect(await settlesSoon(asked)).toBe(true);
  });

  it('give the offer no pass and no sale when Stripe gives no price', async () => {
    mocks.fetch.mockImplementation(() => Promise.reject(new Error('down')));
    expect(await offer()).toMatchObject({ products: [], supporterOnSale: false });
  });
});
