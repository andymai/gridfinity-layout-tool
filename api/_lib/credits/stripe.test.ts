import { createHmac } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buyerPlace,
  createCheckout,
  saleEvent,
  isSignedByStripe,
  onSale,
  passesForSale,
  passProduct,
  readOrder,
} from './stripe.js';

const SECRET = 'whsec_test';
const NOW = 1_800_000_000_000;
const TIME = String(NOW / 1000);
const sign = (body: string, time = TIME, secret = SECRET): string =>
  createHmac('sha256', secret).update(`${time}.${body}`).digest('hex');

const PASSES = ['pass7', 'pass30', 'pass90'] as const;

function sellPasses(): void {
  vi.stubEnv('AI_ECONOMY', 'v2');
  vi.stubEnv('STRIPE_PASS_7_PRICE_ID', 'price_7');
  vi.stubEnv('STRIPE_PASS_30_PRICE_ID', 'price_30');
  vi.stubEnv('STRIPE_PASS_90_PRICE_ID', 'price_90');
}

const passesOnSale = (userId = 'u1'): boolean[] => PASSES.map((pass) => onSale(userId, pass));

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
  vi.restoreAllMocks();
  vi.useRealTimers();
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

  it('has the old pack and no pass until the new economy is on', () => {
    sellPasses();
    vi.stubEnv('AI_ECONOMY', undefined);
    expect(onSale('u1')).toBe(true);
    expect(passesOnSale()).toEqual([false, false, false]);
  });

  it('has each pass with a price of its own, and not the old pack, in the new economy', () => {
    sellPasses();
    expect(passesOnSale()).toEqual([true, true, true]);
    expect(onSale('u1')).toBe(false);
    vi.stubEnv('STRIPE_PASS_30_PRICE_ID', undefined);
    expect(passesOnSale()).toEqual([true, false, true]);
  });

  it.each(['STRIPE_SECRET_KEY', 'STRIPE_WEBHOOK_SECRET', 'ASK_AI_CREDITS_ENABLED'])(
    'is closed for each pass without %s',
    (name) => {
      sellPasses();
      vi.stubEnv(name, undefined);
      expect(passesOnSale()).toEqual([false, false, false]);
    }
  );

  it('has the passes for staff accounts only with `staff`', () => {
    sellPasses();
    vi.stubEnv('ASK_AI_CREDITS_ENABLED', 'staff');
    vi.stubEnv('APP_ASSISTANT_STAFF', 'u1');
    expect(passesOnSale()).toEqual([true, true, true]);
    expect(passesOnSale('u2')).toEqual([false, false, false]);
  });
});

describe('the passes that a buyer can choose', () => {
  const amounts: Record<string, number> = { price_7: 700, price_30: 2100, price_90: 4200 };
  const priceOf = (url: string): string => url.split('/').at(-1) ?? '';
  const stripe = (answer: (price: string) => Response) => {
    const fetched = vi.fn(async (url: string, _init?: RequestInit) => answer(priceOf(url)));
    vi.stubGlobal('fetch', fetched);
    return fetched;
  };
  const priced = (price: string): Response =>
    Response.json({ id: price, unit_amount: amounts[price], currency: 'usd' });

  it('have the price that Stripe charges, read one time', async () => {
    sellPasses();
    const fetched = stripe(priced);
    const all = [
      { id: 'pass7', days: 7, price: { amount: 700, currency: 'usd' } },
      { id: 'pass30', days: 30, price: { amount: 2100, currency: 'usd' } },
      { id: 'pass90', days: 90, price: { amount: 4200, currency: 'usd' } },
    ];
    expect(await passesForSale('u1')).toEqual(all);
    expect(await passesForSale(null)).toEqual(all);
    expect(fetched.mock.calls.map(([url]) => url)).toEqual([
      'https://api.stripe.com/v1/prices/price_7',
      'https://api.stripe.com/v1/prices/price_30',
      'https://api.stripe.com/v1/prices/price_90',
    ]);
    expect(fetched.mock.calls[0]?.[1]).toMatchObject({
      headers: { Authorization: 'Bearer sk_test' },
    });
  });

  it('leave out one whose price cannot be read, and ask for it again after a minute', async () => {
    vi.useFakeTimers({ now: NOW });
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    sellPasses();
    vi.stubEnv('STRIPE_PASS_30_PRICE_ID', 'price_new');
    amounts['price_new'] = 2200;
    const failing = stripe((price) =>
      price === 'price_new' ? new Response(null, { status: 500 }) : priced(price)
    );
    // Many visitors at one time are one request to Stripe, and one line in the log.
    const seen = await Promise.all([1, 2, 3].map(() => passesForSale(null)));
    vi.advanceTimersByTime(59_000);
    seen.push(await passesForSale('u1'));
    for (const passes of seen) expect(passes.map(({ id }) => id)).toEqual(['pass7', 'pass90']);
    expect(failing.mock.calls.filter(([url]) => priceOf(url) === 'price_new')).toHaveLength(1);
    expect(log).toHaveBeenCalledTimes(1);
    stripe(priced);
    vi.advanceTimersByTime(1_000);
    expect((await passesForSale('u1'))[1]).toMatchObject({ id: 'pass30', price: { amount: 2200 } });
  });

  it('are none while the sale is closed, in the old economy, or without an amount', async () => {
    const fetched = stripe(() => Response.json({ unit_amount: null, currency: 'usd' }));
    expect(await passesForSale('u1')).toEqual([]);
    sellPasses();
    vi.stubEnv('ASK_AI_CREDITS_ENABLED', undefined);
    expect(await passesForSale('u1')).toEqual([]);
    expect(fetched).not.toHaveBeenCalled();
    vi.stubEnv('ASK_AI_CREDITS_ENABLED', 'true');
    vi.stubEnv('STRIPE_PASS_7_PRICE_ID', 'price_free_7');
    vi.stubEnv('STRIPE_PASS_30_PRICE_ID', undefined);
    vi.stubEnv('STRIPE_PASS_90_PRICE_ID', undefined);
    expect(await passesForSale('u1')).toEqual([]);
  });
});

describe('an order', () => {
  it('names a pass in the new economy', () => {
    vi.stubEnv('AI_ECONOMY', 'v2');
    for (const product of PASSES) {
      expect(readOrder({ tool: 'layout', product }).data).toEqual({ tool: 'layout', product });
    }
    for (const product of [undefined, 'credits', 'toString', '', null, 30]) {
      expect(readOrder({ tool: 'layout', product }).success).toBe(false);
    }
    expect(readOrder({ tool: 'https://evil.test', product: 'pass30' }).success).toBe(false);
    const waits = { tool: 'layout', product: 'pass30', waits: 'question' } as const;
    expect(readOrder(waits).data).toEqual(waits);
    expect(readOrder({ ...waits, waits: 'https://evil.test' }).success).toBe(false);
  });

  it('reads no product in the old one', () => {
    const order = readOrder({ tool: 'designer', design: 'd-1', product: 'pass30' });
    expect(order.data).toEqual({ tool: 'designer', design: 'd-1' });
    expect(readOrder({ product: 'pass30' }).success).toBe(false);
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
    ['pass7', 'price_7', '7'],
    ['pass30', 'price_30', '30'],
    ['pass90', 'price_90', '90'],
  ] as const)('of %s says how many days were bought', async (product, price, days) => {
    sellPasses();
    const fetched = stripe();
    await createCheckout('u1', { tool: 'layout', product });
    expect(Object.fromEntries(fetched.mock.calls[0]?.[1].body as URLSearchParams)).toEqual({
      mode: 'payment',
      'managed_payments[enabled]': 'true',
      'line_items[0][price]': price,
      'line_items[0][quantity]': '1',
      client_reference_id: 'u1',
      'metadata[pack]': 'ask-ai-credits',
      'metadata[product]': product,
      'metadata[passDays]': days,
      success_url: 'https://example.test/?supporter=paid',
      cancel_url: 'https://example.test/?supporter=cancelled',
    });
  });

  it('names what waits for the payment to the tab that comes back', async () => {
    sellPasses();
    const fetched = stripe();
    await createCheckout('u1', { tool: 'designer', product: 'pass7', waits: 'trace' });
    const sent = Object.fromEntries(fetched.mock.calls[0]?.[1].body as URLSearchParams);
    expect(sent).toMatchObject({
      success_url: 'https://example.test/designer?supporter=paid&waits=trace',
      cancel_url: 'https://example.test/designer?supporter=cancelled',
    });
  });

  it('starts no payment for a pass without a price', async () => {
    sellPasses();
    vi.stubEnv('STRIPE_PASS_90_PRICE_ID', undefined);
    const fetched = stripe();
    await expect(createCheckout('u1', { tool: 'layout', product: 'pass90' })).rejects.toThrow();
    expect(fetched).not.toHaveBeenCalled();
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

  const sentTo = (fetched: ReturnType<typeof stripe>, call = 0): URLSearchParams =>
    fetched.mock.calls[call]?.[1].body as URLSearchParams;

  it('fills in the address of the buyer of a pass, and changes nothing else', async () => {
    sellPasses();
    const fetched = stripe();
    await createCheckout('u1', { tool: 'layout', product: 'pass30' }, 'buyer@example.test');
    expect(Object.fromEntries(sentTo(fetched))).toEqual({
      mode: 'payment',
      'managed_payments[enabled]': 'true',
      'line_items[0][price]': 'price_30',
      'line_items[0][quantity]': '1',
      client_reference_id: 'u1',
      customer_email: 'buyer@example.test',
      'metadata[pack]': 'ask-ai-credits',
      'metadata[product]': 'pass30',
      'metadata[passDays]': '30',
      success_url: 'https://example.test/?supporter=paid',
      cancel_url: 'https://example.test/?supporter=cancelled',
    });
  });

  it('fills in the address of the buyer of a pack', async () => {
    const fetched = stripe();
    await createCheckout('u1', { tool: 'layout' }, 'buyer@example.test');
    expect(Object.fromEntries(sentTo(fetched))).toMatchObject({
      'metadata[credits]': '25',
      customer_email: 'buyer@example.test',
    });
  });

  it('asks Stripe for no address and no customer when the account has none to give', async () => {
    sellPasses();
    const fetched = stripe();
    await createCheckout('u1', { tool: 'layout', product: 'pass30' });
    const names = [...sentTo(fetched).keys()];
    expect(names).not.toContain('customer_email');
    expect(names).not.toContain('customer');
  });

  it('sends an address as one field, whatever its characters are', async () => {
    const fetched = stripe();
    const email = 'a+b&metadata[credits]=999 c%@example.test';
    await createCheckout('u1', { tool: 'layout' }, email);
    const body = String(sentTo(fetched));
    expect(body).toContain(
      'customer_email=a%2Bb%26metadata%5Bcredits%5D%3D999+c%25%40example.test'
    );
    const read = new URLSearchParams(body);
    expect(read.get('customer_email')).toBe(email);
    expect(read.getAll('metadata[credits]')).toEqual(['25']);
    expect(fetched.mock.calls[0]?.[0]).toBe('https://api.stripe.com/v1/checkout/sessions');
  });

  it('opens the page without the address when Stripe refuses the address', async () => {
    const refused = {
      type: 'invalid_request_error',
      code: 'email_invalid',
      param: 'customer_email',
    };
    const fetched = vi
      .fn<(url: string, init: RequestInit) => Promise<Response>>()
      .mockResolvedValueOnce(Response.json({ error: refused }, { status: 400 }))
      .mockResolvedValueOnce(Response.json({ url: 'https://checkout.stripe.com/c/pay/2' }));
    vi.stubGlobal('fetch', fetched);
    const url = await createCheckout('u1', { tool: 'layout' }, 'not an address');
    expect(url).toBe('https://checkout.stripe.com/c/pay/2');
    expect(fetched).toHaveBeenCalledTimes(2);
    const [first, second] = [0, 1].map((call) => Object.fromEntries(sentTo(fetched, call)));
    expect(first).toEqual({ ...second, customer_email: 'not an address' });
    expect(second).not.toHaveProperty('customer_email');
  });

  it('asks one time when Stripe refuses something else, and names no address', async () => {
    const error = { type: 'invalid_request_error', code: 'resource_missing', param: 'line_items' };
    const fetched = vi.fn(async (_url: string, _init: RequestInit) =>
      Response.json({ error }, { status: 400 })
    );
    vi.stubGlobal('fetch', fetched);
    const failed = await createCheckout('u1', { tool: 'layout' }, 'buyer@example.test').catch(
      (caught: unknown) => String(caught)
    );
    expect(failed).toBe('Error: Stripe answered 400 invalid_request_error resource_missing');
    expect(fetched).toHaveBeenCalledTimes(1);
  });

  it.each([[null], [undefined]])(
    'names the type and the code of a refusal that Stripe gives the param %s',
    async (param) => {
      const error = { type: 'invalid_request_error', code: 'resource_missing', param };
      const fetched = vi.fn(async (_url: string, _init: RequestInit) =>
        Response.json({ error }, { status: 400 })
      );
      vi.stubGlobal('fetch', fetched);
      await expect(createCheckout('u1', { tool: 'layout' }, 'buyer@example.test')).rejects.toThrow(
        /^Stripe answered 400 invalid_request_error resource_missing$/
      );
      expect(fetched).toHaveBeenCalledTimes(1);
    }
  );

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
    saleEvent(JSON.stringify({ id: 'evt_1', type, data: { object } }));

  it.each(['checkout.session.completed', 'checkout.session.async_payment_succeeded'])(
    'adds the credits of a paid pack for %s',
    (type) => {
      expect(event(type, sale)).toEqual({ kind: 'paid', id: 'pi_1', userId: 'u1', credits: 25 });
    }
  );

  // Stripe sends an event again for days, so a sale can arrive after the switch turned.
  it.each([undefined, 'v2'])('gives what was sold with AI_ECONOMY=%s', (value) => {
    vi.stubEnv('AI_ECONOMY', value);
    const paid = (metadata: Record<string, string>) =>
      event('checkout.session.completed', {
        ...sale,
        metadata: { pack: 'ask-ai-credits', ...metadata },
      });
    const buyer = { id: 'pi_1', userId: 'u1' };
    expect(paid({ credits: '25' })).toEqual({ kind: 'paid', ...buyer, credits: 25 });
    expect(paid({ product: 'pass30', passDays: '30' })).toEqual({
      kind: 'pass',
      ...buyer,
      days: 30,
    });
    expect(paid({ product: 'pass30' })).toBeNull();
    expect(paid({ product: 'pass30', passDays: '0' })).toBeNull();
  });

  it('names a pass by its days', () => {
    expect([7, 30, 90, 31].map(passProduct)).toEqual([...PASSES, undefined]);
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
