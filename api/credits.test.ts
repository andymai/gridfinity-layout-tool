import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import handler from './credits.js';
import type * as Stripe from './_lib/credits/stripe.js';

const mocks = vi.hoisted(() => ({
  checkRateLimit: vi.fn(),
  requireSession: vi.fn(),
  onSale: vi.fn(),
  createCheckout: vi.fn(),
  passesForSale: vi.fn(),
  readOptionalSession: vi.fn(),
  supporterField: vi.fn(),
  getRedis: vi.fn(),
  verifiedEmailOf: vi.fn(),
  logError: vi.fn(),
}));

vi.mock('./_lib/rateLimit.js', () => ({
  checkRateLimit: mocks.checkRateLimit,
  getClientIP: () => '203.0.113.9',
  getRedis: mocks.getRedis,
}));
vi.mock('./_lib/credits/kofiRewards.js', () => ({ verifiedEmailOf: mocks.verifiedEmailOf }));
vi.mock('./_lib/logger.js', () => ({ logger: { error: mocks.logError } }));
vi.mock('./_lib/session.js', () => ({
  requireSession: mocks.requireSession,
  readOptionalSession: mocks.readOptionalSession,
}));
vi.mock('./_lib/docsAsk/allowance.js', () => ({ supporterField: mocks.supporterField }));
vi.mock('./_lib/credits/stripe.js', async (importOriginal) => ({
  ...(await importOriginal<typeof Stripe>()),
  onSale: mocks.onSale,
  createCheckout: mocks.createCheckout,
  passesForSale: mocks.passesForSale,
}));

async function call(method: string, body?: unknown): Promise<{ status: number; body: unknown }> {
  const got = { status: 0, body: null as unknown };
  const res = {
    setHeader: () => res,
    status: (code: number) => ((got.status = code), res),
    json: (value: unknown) => ((got.body = value), res),
    end: () => res,
  };
  await handler({ method, body, headers: {} } as VercelRequest, res as unknown as VercelResponse);
  return got;
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.checkRateLimit.mockResolvedValue({ allowed: true });
  mocks.requireSession.mockResolvedValue({ userId: 'u1' });
  mocks.onSale.mockReturnValue(true);
  mocks.createCheckout.mockResolvedValue('https://checkout.stripe.com/c/pay/1');
});

afterEach(() => vi.unstubAllEnvs());

describe('the offer, with AI_ECONOMY=v2', () => {
  const PASS = { id: 'pass30', days: 30, price: { amount: 2100, currency: 'usd' } };
  beforeEach(() => {
    vi.stubEnv('AI_ECONOMY', 'v2');
    mocks.readOptionalSession.mockResolvedValue(null);
    mocks.passesForSale.mockResolvedValue([PASS]);
    mocks.supporterField.mockResolvedValue({ supporter: null });
  });

  it('names what is on sale, about what the allowance starts with, and the time of the account', async () => {
    expect(await call('GET')).toEqual({
      status: 200,
      body: {
        products: [PASS],
        start: { traces: 40, questions: 20 },
        aDay: { traces: 7, questions: 4 },
        supporter: null,
      },
    });
    expect(mocks.passesForSale).toHaveBeenCalledWith(null);
    expect(mocks.checkRateLimit).toHaveBeenCalledExactlyOnceWith('203.0.113.9', 'credits.read');
    mocks.readOptionalSession.mockResolvedValue({ userId: 'u1' });
    await call('GET');
    expect(mocks.passesForSale).toHaveBeenLastCalledWith('u1');
  });

  it('reads nothing for a network that asks too often', async () => {
    mocks.checkRateLimit.mockResolvedValue({ allowed: false, retryAfterSeconds: 9 });
    expect((await call('GET')).status).toBe(429);
    expect(mocks.passesForSale).not.toHaveBeenCalled();
  });
});

describe('a purchase of a pass, with AI_ECONOMY=v2', () => {
  beforeEach(() => vi.stubEnv('AI_ECONOMY', 'v2'));

  it('gives the page of Stripe for the pass that the buyer chose', async () => {
    expect((await call('POST', { tool: 'layout', product: 'pass30' })).status).toBe(200);
    expect(mocks.onSale).toHaveBeenCalledWith('u1', 'pass30');
    expect(mocks.createCheckout).toHaveBeenCalledWith('u1', { tool: 'layout', product: 'pass30' });
  });

  it('starts nothing for a pass that is not on sale, while others are', async () => {
    mocks.onSale.mockImplementation((_user: string, product?: string) => product === 'pass7');
    expect((await call('POST', { tool: 'layout', product: 'pass90' })).status).toBe(503);
    expect(mocks.createCheckout).not.toHaveBeenCalled();
  });

  it.each([{ tool: 'layout' }, { tool: 'layout', product: 'pack' }, { product: 'pass30' }])(
    'names a wrong request as one, whatever is on sale: %j',
    async (body) => {
      mocks.onSale.mockReturnValue(false);
      expect((await call('POST', body)).status).toBe(400);
      expect(mocks.createCheckout).not.toHaveBeenCalled();
    }
  );
});

describe('a purchase', () => {
  it('gives the page of Stripe for the signed-in account', async () => {
    expect(await call('POST', { tool: 'designer', design: 'd-1' })).toEqual({
      status: 200,
      body: { url: 'https://checkout.stripe.com/c/pay/1' },
    });
    expect(mocks.createCheckout).toHaveBeenCalledWith('u1', { tool: 'designer', design: 'd-1' });
  });

  it('takes no other method', async () => {
    expect((await call('GET')).status).toBe(405);
    expect(mocks.requireSession).not.toHaveBeenCalled();
  });

  it('starts nothing without a session', async () => {
    mocks.requireSession.mockResolvedValue(null);
    await call('POST', { tool: 'designer' });
    expect(mocks.createCheckout).not.toHaveBeenCalled();
  });

  it.each([
    ['the sale is closed', 503, () => mocks.onSale.mockReturnValue(false), { tool: 'layout' }],
    ['the tool is unknown', 400, () => undefined, { tool: 'https://evil.test' }],
    ['the body is missing', 400, () => undefined, undefined],
    [
      'the account asks too often',
      429,
      () => mocks.checkRateLimit.mockResolvedValue({ allowed: false, retryAfterSeconds: 9 }),
      { tool: 'layout' },
    ],
  ])('starts nothing when %s', async (_name, status, prepare, body) => {
    prepare();
    expect((await call('POST', body)).status).toBe(status);
    expect(mocks.createCheckout).not.toHaveBeenCalled();
    expect(mocks.checkRateLimit).toHaveBeenCalledExactlyOnceWith('u1', 'credits.checkout');
  });

  it('refuses an account that asks too often before it reads the request', async () => {
    mocks.checkRateLimit.mockResolvedValue({ allowed: false, retryAfterSeconds: 9 });
    expect((await call('POST', { tool: 'https://evil.test' })).status).toBe(429);
    expect(mocks.onSale).not.toHaveBeenCalled();
  });

  it('names a closed sale before a wrong request', async () => {
    mocks.onSale.mockReturnValue(false);
    expect((await call('POST', { tool: 'https://evil.test' })).status).toBe(503);
  });

  it('answers 502 when Stripe refuses', async () => {
    mocks.createCheckout.mockRejectedValue(new Error('Stripe answered 400'));
    expect((await call('POST', { tool: 'layout' })).status).toBe(502);
  });
});

describe('the address that the payment page starts with', () => {
  const ORDER = { tool: 'layout' };
  const EMAIL = 'buyer@example.test';
  const profiles = (get: () => Promise<string | null>) => {
    const redis = { get: vi.fn(get) };
    mocks.getRedis.mockReturnValue(redis);
    return redis;
  };

  it('is the verified address of the account that buys', async () => {
    const redis = profiles(async () => 'the profile');
    mocks.verifiedEmailOf.mockReturnValue(EMAIL);
    const answer = await call('POST', ORDER);
    expect(redis.get).toHaveBeenCalledExactlyOnceWith('users:u1:profile');
    expect(mocks.verifiedEmailOf).toHaveBeenCalledExactlyOnceWith('the profile');
    expect(mocks.createCheckout).toHaveBeenCalledExactlyOnceWith('u1', ORDER, EMAIL);
    expect(JSON.stringify(answer)).not.toContain(EMAIL);
  });

  it('is none for an account with no verified address', async () => {
    profiles(async () => 'the profile');
    mocks.verifiedEmailOf.mockReturnValue(null);
    expect((await call('POST', ORDER)).status).toBe(200);
    expect(mocks.createCheckout).toHaveBeenCalledExactlyOnceWith('u1', ORDER);
  });

  it('is none without the store of the profiles', async () => {
    mocks.getRedis.mockReturnValue(null);
    expect((await call('POST', ORDER)).status).toBe(200);
    expect(mocks.createCheckout).toHaveBeenCalledExactlyOnceWith('u1', ORDER);
    expect(mocks.verifiedEmailOf).not.toHaveBeenCalled();
  });

  it('is none when the profile cannot be read, and the page still opens', async () => {
    profiles(async () => Promise.reject(new Error(`no answer for ${EMAIL}`)));
    expect((await call('POST', ORDER)).status).toBe(200);
    expect(mocks.createCheckout).toHaveBeenCalledExactlyOnceWith('u1', ORDER);
    expect(mocks.logError).toHaveBeenCalledTimes(1);
  });

  it('is read for no request that starts no payment', async () => {
    const redis = profiles(async () => 'the profile');
    await call('POST', { tool: 'https://evil.test' });
    mocks.onSale.mockReturnValue(false);
    await call('POST', ORDER);
    expect(redis.get).not.toHaveBeenCalled();
  });

  it('is in no log when Stripe refuses', async () => {
    profiles(async () => 'the profile');
    mocks.verifiedEmailOf.mockReturnValue(EMAIL);
    mocks.createCheckout.mockRejectedValue(new Error('Stripe answered 400'));
    const answer = await call('POST', ORDER);
    expect(answer.status).toBe(502);
    expect(JSON.stringify([answer, mocks.logError.mock.calls])).not.toContain(EMAIL);
  });
});
