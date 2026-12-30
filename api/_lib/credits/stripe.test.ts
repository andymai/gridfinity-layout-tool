import { createHmac } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buyerPlace, createCheckout, creditsEvent, isSignedByStripe, onSale } from './stripe.js';

const SECRET = 'whsec_test';
const NOW = 1_800_000_000_000;
const TIME = String(NOW / 1000);
const sign = (body: string, time = TIME, secret = SECRET): string =>
  createHmac('sha256', secret).update(`${time}.${body}`).digest('hex');

beforeEach(() => {
  vi.stubEnv('STRIPE_SECRET_KEY', 'sk_test');
  vi.stubEnv('STRIPE_CREDITS_PRICE_ID', 'price_1');
  vi.stubEnv('STRIPE_WEBHOOK_SECRET', SECRET);
  vi.stubEnv('ASK_AI_CREDITS_ENABLED', 'true');
  vi.stubEnv('VERCEL_PROJECT_PRODUCTION_URL', 'example.test');
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('the sale', () => {
  it('is closed until the switch is on', () => {
    vi.stubEnv('ASK_AI_CREDITS_ENABLED', undefined);
    expect(onSale('u1')).toBe(false);
  });

  it('is open to staff accounts only with `staff`', () => {
    vi.stubEnv('ASK_AI_CREDITS_ENABLED', 'staff');
    vi.stubEnv('APP_ASSISTANT_STAFF', 'u1, u2');
    expect([onSale('u1'), onSale('u3'), onSale(null)]).toEqual([true, false, false]);
  });

  it.each(['STRIPE_SECRET_KEY', 'STRIPE_CREDITS_PRICE_ID', 'STRIPE_WEBHOOK_SECRET'])(
    'is closed without %s',
    (name) => {
      vi.stubEnv(name, undefined);
      expect(onSale('u1')).toBe(false);
    }
  );
});

describe('a checkout', () => {
  it('sells one pack through Managed Payments and comes back to the open design', async () => {
    const fetched = vi.fn(async (_url: string, _init: RequestInit) =>
      Response.json({ url: 'https://checkout.stripe.com/c/pay/1' })
    );
    vi.stubGlobal('fetch', fetched);
    const from = { tool: 'designer', design: 'd-1' } as const;
    expect(await createCheckout('u1', from)).toBe('https://checkout.stripe.com/c/pay/1');
    const [url, init] = fetched.mock.calls[0] ?? [];
    expect(url).toBe('https://api.stripe.com/v1/checkout/sessions');
    expect(Object.fromEntries(init?.body as URLSearchParams)).toEqual({
      mode: 'payment',
      'managed_payments[enabled]': 'true',
      'line_items[0][price]': 'price_1',
      'line_items[0][quantity]': '1',
      client_reference_id: 'u1',
      'metadata[pack]': 'ask-ai-credits',
      'metadata[credits]': '25',
      success_url: 'https://example.test/designer?id=d-1&credits=bought',
      cancel_url: 'https://example.test/designer?id=d-1&credits=cancelled',
    });
  });

  it('fails with the code of Stripe, and without its message, which can hold a part of the key', async () => {
    const error = { type: 'invalid_request_error', code: 'resource_missing', message: 'sk_live_x' };
    vi.stubGlobal('fetch', async () => Response.json({ error }, { status: 400 }));
    await expect(createCheckout('u1', { tool: 'layout' })).rejects.toThrow(
      /^Stripe answered 400 invalid_request_error resource_missing$/
    );
  });

  it('takes no place outside its own tools', () => {
    const takes = (from: unknown): boolean => buyerPlace.safeParse(from).success;
    expect(takes({ tool: 'layout' })).toBe(true);
    expect(takes({ tool: 'https://evil.test' })).toBe(false);
    expect(takes({ tool: 'toString' })).toBe(false);
    expect(takes({ tool: 'designer', design: '../?x=1' })).toBe(false);
    expect(takes(undefined)).toBe(false);
  });
});

describe('the signature', () => {
  const body = '{"id":"evt_1"}';
  const signed = (header: string | null, now = NOW): boolean =>
    isSignedByStripe(body, header, SECRET, now);

  it('passes for the exact body, also with a second secret and unknown entries', () => {
    expect(signed(`t=${TIME},v1=${sign(body)}`)).toBe(true);
    const old = sign(body, TIME, 'whsec_old');
    expect(signed(`t=${TIME},v1=${old},v1=${sign(body)},v0=zz,payload=ab`)).toBe(true);
  });

  it.each([
    ['no header', null],
    ['an empty header', ''],
    ['another body', `t=${TIME},v1=${sign('{"id":"evt_2"}')}`],
    ['another secret', `t=${TIME},v1=${sign(body, TIME, 'whsec_other')}`],
    ['another time', `t=${Number(TIME) + 1},v1=${sign(body)}`],
    ['the old scheme', `t=${TIME},v0=${sign(body)}`],
    ['a signature that is no hex', `t=${TIME},v1=zz`],
    ['no time', `v1=${sign(body)}`],
  ])('fails for %s', (_name, header) => {
    expect(signed(header)).toBe(false);
  });

  it('fails for a replay after five minutes', () => {
    const header = `t=${TIME},v1=${sign(body)}`;
    expect(signed(header, NOW + 299_000)).toBe(true);
    expect(signed(header, NOW + 301_000)).toBe(false);
  });
});

describe('an event', () => {
  const sale = {
    payment_status: 'paid',
    payment_intent: 'pi_1',
    client_reference_id: 'u1',
    metadata: { pack: 'ask-ai-credits', credits: '25' },
  };
  const event = (type: string, object: unknown) =>
    creditsEvent(JSON.stringify({ id: 'evt_1', type, data: { object } }));

  it.each(['checkout.session.completed', 'checkout.session.async_payment_succeeded'])(
    'adds the credits of a paid pack for %s',
    (type) => {
      expect(event(type, sale)).toEqual({ kind: 'paid', id: 'pi_1', userId: 'u1', credits: 25 });
    }
  );

  it.each([
    ['money that did not arrive yet', { ...sale, payment_status: 'unpaid' }],
    ['another product', { ...sale, metadata: {} }],
    ['another shop on the account', { ...sale, metadata: { pack: 'membership', credits: '25' } }],
    ['a payment with no account', { ...sale, client_reference_id: null }],
    ['a number of credits below one', { ...sale, metadata: { ...sale.metadata, credits: '-5' } }],
  ])('adds nothing for %s', (_name, object) => {
    expect(event('checkout.session.completed', object)).toBeNull();
  });

  it('gives the refunded share of the price in any currency', () => {
    const charge = { amount: 460, amount_refunded: 184, payment_intent: 'pi_1' };
    expect(event('charge.refunded', charge)).toEqual({ kind: 'refunded', id: 'pi_1', share: 0.4 });
  });

  it('ignores the other events, and a charge with no payment', () => {
    expect(event('payment_intent.succeeded', sale)).toBeNull();
    const charge = { amount: 460, amount_refunded: 460, payment_intent: null };
    expect(event('charge.refunded', charge)).toBeNull();
  });
});
