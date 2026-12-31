import { createHmac } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buyerPlace,
  checkoutOrder,
  createCheckout,
  creditsEvent,
  isSignedByStripe,
  onSale,
} from './stripe.js';

const SECRET = 'whsec_test';
const NOW = 1_800_000_000_000;
const TIME = String(NOW / 1000);
const sign = (body: string, time = TIME, secret = SECRET): string =>
  createHmac('sha256', secret).update(`${time}.${body}`).digest('hex');

const PRODUCT_IDS = ['credits100', 'pass30', 'pass90'] as const;

function sellNewProducts(): void {
  vi.stubEnv('AI_ECONOMY', 'v2');
  vi.stubEnv('STRIPE_CREDITS_100_PRICE_ID', 'price_credits');
  vi.stubEnv('STRIPE_PASS_30_PRICE_ID', 'price_pass30');
  vi.stubEnv('STRIPE_PASS_90_PRICE_ID', 'price_pass90');
}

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

  it('has no product but the old pack until the new economy is on', () => {
    sellNewProducts();
    vi.stubEnv('AI_ECONOMY', undefined);
    expect(onSale('u1')).toBe(true);
    expect(PRODUCT_IDS.map((product) => onSale('u1', product))).toEqual([false, false, false]);
  });

  it('has each product with a price of its own in the new economy', () => {
    sellNewProducts();
    vi.stubEnv('STRIPE_CREDITS_PRICE_ID', undefined);
    expect(PRODUCT_IDS.map((product) => onSale('u1', product))).toEqual([true, true, true]);
    vi.stubEnv('STRIPE_PASS_30_PRICE_ID', undefined);
    expect(PRODUCT_IDS.map((product) => onSale('u1', product))).toEqual([true, false, true]);
    expect(onSale('u1')).toBe(true);
    // A buyer who names no product gets the credits, and not the old pack.
    vi.stubEnv('STRIPE_CREDITS_PRICE_ID', 'price_1');
    vi.stubEnv('STRIPE_CREDITS_100_PRICE_ID', undefined);
    expect(onSale('u1')).toBe(false);
  });

  it.each(['STRIPE_SECRET_KEY', 'STRIPE_WEBHOOK_SECRET', 'ASK_AI_CREDITS_ENABLED'])(
    'is closed for each product without %s',
    (name) => {
      sellNewProducts();
      vi.stubEnv(name, undefined);
      expect(PRODUCT_IDS.map((product) => onSale('u1', product))).toEqual([false, false, false]);
    }
  );

  it('has the products for staff accounts only with `staff`', () => {
    sellNewProducts();
    vi.stubEnv('ASK_AI_CREDITS_ENABLED', 'staff');
    vi.stubEnv('APP_ASSISTANT_STAFF', 'u1');
    expect([onSale('u1', 'pass30'), onSale('u2', 'pass30')]).toEqual([true, false]);
  });
});

describe('a checkout', () => {
  const stripe = () => {
    const fetched = vi.fn(async (_url: string, _init: RequestInit) =>
      Response.json({ url: 'https://checkout.stripe.com/c/pay/1' })
    );
    vi.stubGlobal('fetch', fetched);
    return fetched;
  };

  it.each([
    [undefined, 'price_credits', { product: 'credits100', credits: '100' }],
    ['credits100', 'price_credits', { product: 'credits100', credits: '100' }],
    ['pass30', 'price_pass30', { product: 'pass30', passDays: '30' }],
    ['pass90', 'price_pass90', { product: 'pass90', passDays: '90' }],
  ] as const)('of %s says what was bought', async (product, price, bought) => {
    sellNewProducts();
    const fetched = stripe();
    await createCheckout('u1', { tool: 'layout', ...(product && { product }) });
    expect(Object.fromEntries(fetched.mock.calls[0]?.[1].body as URLSearchParams)).toEqual({
      mode: 'payment',
      'managed_payments[enabled]': 'true',
      'line_items[0][price]': price,
      'line_items[0][quantity]': '1',
      client_reference_id: 'u1',
      'metadata[pack]': 'ask-ai-credits',
      ...Object.fromEntries(Object.entries(bought).map(([key, v]) => [`metadata[${key}]`, v])),
      success_url: 'https://example.test/?credits=bought',
      cancel_url: 'https://example.test/?credits=cancelled',
    });
  });

  it('starts no payment for a product without a price', async () => {
    sellNewProducts();
    vi.stubEnv('STRIPE_PASS_90_PRICE_ID', undefined);
    const fetched = stripe();
    await expect(createCheckout('u1', { tool: 'layout', product: 'pass90' })).rejects.toThrow();
    expect(fetched).not.toHaveBeenCalled();
  });

  it('takes no product outside the three', () => {
    const takes = (product: unknown): boolean =>
      checkoutOrder.safeParse({ tool: 'layout', product }).success;
    expect([undefined, ...PRODUCT_IDS].every(takes)).toBe(true);
    expect(['credits', 'toString', '', null, 25].some(takes)).toBe(false);
  });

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

  // Stripe sends an event again for days, so a sale can arrive after the switch turned.
  it.each([undefined, 'v2'])('grants what its metadata says with AI_ECONOMY=%s', (value) => {
    vi.stubEnv('AI_ECONOMY', value);
    const paid = (metadata: Record<string, string>) =>
      event('checkout.session.completed', {
        ...sale,
        metadata: { pack: 'ask-ai-credits', ...metadata },
      });
    const buyer = { id: 'pi_1', userId: 'u1' };
    expect(paid({ credits: '25' })).toEqual({ kind: 'paid', ...buyer, credits: 25 });
    expect(paid({ product: 'credits100', credits: '100' })).toEqual({
      kind: 'paid',
      ...buyer,
      credits: 100,
      product: 'credits100',
    });
    expect(paid({ product: 'pass30', passDays: '30' })).toEqual({
      kind: 'pass',
      ...buyer,
      days: 30,
    });
    expect(paid({ product: 'pass90', passDays: '90' })).toMatchObject({ kind: 'pass', days: 90 });
    expect(paid({ product: 'pass30' })).toBeNull();
    expect(paid({ product: 'pass30', passDays: '0' })).toBeNull();
  });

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
