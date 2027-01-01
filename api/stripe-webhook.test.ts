import { createHmac } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import webhook from './stripe-webhook.js';

const mocks = vi.hoisted(() => ({
  getRedis: vi.fn(),
  checkRateLimit: vi.fn(),
  grantCredits: vi.fn(),
  grantDays: vi.fn(),
  takeBackCredits: vi.fn(),
  takeBackDays: vi.fn(),
  captureServerEvent: vi.fn(),
  emailPassBuyer: vi.fn(),
  waitUntil: vi.fn(),
  logError: vi.fn(),
}));

vi.mock('./_lib/rateLimit.js', () => ({
  getRedis: mocks.getRedis,
  checkRateLimit: mocks.checkRateLimit,
}));
vi.mock('./_lib/credits/ledger.js', () => ({
  grantCredits: mocks.grantCredits,
  grantDays: mocks.grantDays,
  takeBackCredits: mocks.takeBackCredits,
  takeBackDays: mocks.takeBackDays,
}));
vi.mock('./_lib/credits/passEmail.js', () => ({ emailPassBuyer: mocks.emailPassBuyer }));
vi.mock('@vercel/functions', () => ({ waitUntil: mocks.waitUntil }));
vi.mock('./_lib/logger.js', () => ({ logger: { error: mocks.logError } }));
vi.mock('./_lib/serverEvents.js', () => ({ captureServerEvent: mocks.captureServerEvent }));

const SECRET = 'whsec_test';
const sale = {
  payment_status: 'paid',
  payment_intent: 'pi_1',
  client_reference_id: 'u1',
  metadata: { pack: 'ask-ai-credits', credits: '25' },
};

async function reply(type: string, object: unknown, secret = SECRET): Promise<Response> {
  // Spaces and a letter outside ASCII, which a parse and a new stringify would not keep as bytes.
  const body = `{ "type": "${type}",  "data": { "object": ${JSON.stringify(object)} }, "x": "é" }`;
  const time = Math.floor(Date.now() / 1000);
  const signature = createHmac('sha256', secret).update(`${time}.${body}`).digest('hex');
  const headers = { 'stripe-signature': `t=${time},v1=${signature}` };
  const request = new Request('https://example.test/api', { method: 'POST', body, headers });
  return webhook.fetch(request);
}

const send = async (...sent: Parameters<typeof reply>): Promise<number> =>
  (await reply(...sent)).status;

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv('STRIPE_WEBHOOK_SECRET', SECRET);
  mocks.getRedis.mockReturnValue({});
  mocks.checkRateLimit.mockResolvedValue({ allowed: true });
  mocks.grantCredits.mockResolvedValue('added');
  mocks.grantDays.mockResolvedValue('added');
  mocks.takeBackCredits.mockResolvedValue(10);
  mocks.takeBackDays.mockResolvedValue(null);
});

afterEach(() => vi.unstubAllEnvs());

describe('the Stripe webhook', () => {
  it('adds the credits of a payment, also while nothing is on sale', async () => {
    vi.stubEnv('ASK_AI_CREDITS_ENABLED', undefined);
    expect(await send('checkout.session.completed', sale)).toBe(200);
    expect(mocks.grantCredits).toHaveBeenCalledWith(
      {},
      { kind: 'paid', id: 'pi_1', userId: 'u1', credits: 25 }
    );
    expect(mocks.captureServerEvent).toHaveBeenCalledWith(
      'ask_ai_credits_bought',
      'stripe-webhook',
      { credits: 25 }
    );
  });

  it('counts a payment that Stripe sends again only once', async () => {
    mocks.grantCredits.mockResolvedValue('known');
    expect(await send('checkout.session.completed', sale)).toBe(200);
    expect(mocks.captureServerEvent).not.toHaveBeenCalled();
  });

  it('reports a payment for a deleted account, because the buyer needs the money back', async () => {
    mocks.grantCredits.mockResolvedValue('no-account');
    expect(await send('checkout.session.completed', sale)).toBe(200);
    expect(mocks.captureServerEvent).not.toHaveBeenCalled();
    expect(mocks.logError).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('Refund'), {
      payment: 'pi_1',
    });
  });

  it('takes the credits of a refund back', async () => {
    const charge = { amount: 500, amount_refunded: 200, payment_intent: 'pi_1' };
    expect(await send('charge.refunded', charge)).toBe(200);
    expect(mocks.takeBackCredits).toHaveBeenCalledWith({}, 'pi_1', 0.4);
  });

  it.each([
    ['added', [['ask_ai_pass_bought', 'stripe-webhook', { product: 'pass90', days: 90 }]], 0],
    ['known', [], 0],
    ['no-account', [], 1],
  ])('adds the days of a pass: %s', async (grant, events, errors) => {
    mocks.grantDays.mockResolvedValue(grant);
    const metadata = { pack: 'ask-ai-credits', product: 'pass90', passDays: '90' };
    expect(await send('checkout.session.completed', { ...sale, metadata })).toBe(200);
    expect(mocks.grantDays).toHaveBeenCalledExactlyOnceWith(
      {},
      { kind: 'pass', id: 'pi_1', userId: 'u1', days: 90 }
    );
    expect(mocks.grantCredits).not.toHaveBeenCalled();
    expect(mocks.captureServerEvent.mock.calls).toEqual(events);
    expect(mocks.emailPassBuyer).toHaveBeenCalledTimes(grant === 'added' ? 1 : 0);
    expect(mocks.logError).toHaveBeenCalledTimes(errors);
  });

  it('answers Stripe before the email to the buyer is sent', async () => {
    const unsent = new Promise<void>(() => {});
    mocks.emailPassBuyer.mockReturnValue(unsent);
    const metadata = { pack: 'ask-ai-credits', product: 'pass30', passDays: '30' };
    expect(await send('checkout.session.completed', { ...sale, metadata })).toBe(200);
    expect(mocks.waitUntil).toHaveBeenCalledExactlyOnceWith(unsent);
  });

  it('takes the days of a refunded pass back', async () => {
    mocks.takeBackCredits.mockResolvedValue(0);
    mocks.takeBackDays.mockResolvedValue({ boughtDays: 30, days: 15 });
    const charge = { amount: 2100, amount_refunded: 1050, payment_intent: 'pi_1' };
    expect(await send('charge.refunded', charge)).toBe(200);
    expect(mocks.takeBackDays).toHaveBeenCalledWith({}, 'pi_1', 0.5);
    expect(mocks.captureServerEvent).toHaveBeenCalledExactlyOnceWith(
      'ask_ai_pass_refunded',
      'stripe-webhook',
      { product: 'pass30', days: 15 }
    );
  });

  it('writes nothing for a wrong signature', async () => {
    const refused = await reply('checkout.session.completed', sale, 'whsec_other');
    expect(refused.status).toBe(400);
    expect(await refused.json()).toMatchObject({ code: 'VALIDATION_ERROR' });
    expect(mocks.getRedis).not.toHaveBeenCalled();
  });

  it('accepts the sale of another product and does nothing with it', async () => {
    expect(await send('checkout.session.completed', { ...sale, metadata: {} })).toBe(200);
    expect(mocks.grantCredits).not.toHaveBeenCalled();
  });

  it.each([
    [
      'the write fails',
      500,
      'SERVER_ERROR',
      () => mocks.grantCredits.mockRejectedValue(new Error('down')),
    ],
    [
      'the store is missing',
      503,
      'SERVICE_UNAVAILABLE',
      () => mocks.getRedis.mockReturnValue(null),
    ],
    [
      'the secret is missing',
      503,
      'CONFIGURATION_ERROR',
      () => vi.stubEnv('STRIPE_WEBHOOK_SECRET', ''),
    ],
  ])(
    'answers an error when %s, so Stripe sends the event again',
    async (_name, status, code, prepare) => {
      prepare();
      const failed = await reply('checkout.session.completed', sale);
      expect(failed.status).toBe(status);
      expect(await failed.json()).toEqual({ error: expect.any(String), code });
    }
  );

  it('caps the signed requests that write, so that Stripe sends the others again', async () => {
    mocks.checkRateLimit.mockResolvedValue({ allowed: false, retryAfterSeconds: 30 });
    const refused = await reply('checkout.session.completed', sale);
    expect(refused.status).toBe(429);
    expect(refused.headers.get('Retry-After')).toBe('30');
    expect(await refused.json()).toMatchObject({ code: 'RATE_LIMITED', retryAfter: 30 });
    expect(mocks.checkRateLimit).toHaveBeenCalledExactlyOnceWith('stripe', 'stripe.webhook');
    expect(mocks.grantCredits).not.toHaveBeenCalled();
  });

  it('refuses another method', async () => {
    const refused = await webhook.fetch(new Request('https://example.test/api'));
    expect(refused.status).toBe(405);
    expect(refused.headers.get('Allow')).toBe('POST');
    expect(await refused.json()).toMatchObject({ code: 'METHOD_NOT_ALLOWED' });
  });
});
