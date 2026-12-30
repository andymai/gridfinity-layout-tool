import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import handler from './credits.js';
import type * as Stripe from './_lib/credits/stripe.js';

const mocks = vi.hoisted(() => ({
  checkRateLimit: vi.fn(),
  getRedis: vi.fn(),
  readOptionalSession: vi.fn(),
  requireSession: vi.fn(),
  readCredits: vi.fn(),
  onSale: vi.fn(),
  createCheckout: vi.fn(),
}));

vi.mock('./_lib/rateLimit.js', () => ({
  checkRateLimit: mocks.checkRateLimit,
  getRedis: mocks.getRedis,
}));
vi.mock('./_lib/session.js', () => ({
  readOptionalSession: mocks.readOptionalSession,
  requireSession: mocks.requireSession,
  checkCsrfDefense: () => true,
}));
vi.mock('./_lib/credits/ledger.js', () => ({ readCredits: mocks.readCredits }));
vi.mock('./_lib/credits/stripe.js', async (importOriginal) => ({
  ...(await importOriginal<typeof Stripe>()),
  onSale: mocks.onSale,
  createCheckout: mocks.createCheckout,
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
  mocks.getRedis.mockReturnValue({});
  mocks.readOptionalSession.mockResolvedValue({ userId: 'u1' });
  mocks.requireSession.mockResolvedValue({ userId: 'u1' });
  mocks.onSale.mockReturnValue(true);
  mocks.readCredits.mockResolvedValue(7);
  mocks.createCheckout.mockResolvedValue('https://checkout.stripe.com/c/pay/1');
});

describe('the status', () => {
  it('gives the credits of the account', async () => {
    expect(await call('GET')).toEqual({
      status: 200,
      body: { onSale: true, pack: 25, signedIn: true, credits: 7 },
    });
  });

  it('answers 200 with no credits for a reader who did not sign in', async () => {
    mocks.readOptionalSession.mockResolvedValue(null);
    expect(await call('GET')).toEqual({
      status: 200,
      body: { onSale: true, pack: 25, signedIn: false, credits: 0 },
    });
    expect(mocks.readCredits).not.toHaveBeenCalled();
  });

  it('still gives the credits when the sale is closed', async () => {
    mocks.onSale.mockReturnValue(false);
    expect((await call('GET')).body).toMatchObject({ onSale: false, credits: 7 });
  });

  it('is an error and not zero when the store does not answer', async () => {
    mocks.readCredits.mockRejectedValue(new Error('down'));
    expect((await call('GET')).status).toBe(503);
  });
});

describe('a purchase', () => {
  it('gives the page of Stripe for the signed-in account', async () => {
    expect(await call('POST', { tool: 'designer', design: 'd-1' })).toEqual({
      status: 200,
      body: { url: 'https://checkout.stripe.com/c/pay/1' },
    });
    expect(mocks.createCheckout).toHaveBeenCalledWith('u1', { tool: 'designer', design: 'd-1' });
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
  });

  it('answers 502 when Stripe refuses', async () => {
    mocks.createCheckout.mockRejectedValue(new Error('Stripe answered 400'));
    expect((await call('POST', { tool: 'layout' })).status).toBe(502);
  });
});
