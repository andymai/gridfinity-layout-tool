import { createHmac, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { isStaff } from '../docsAsk/access.js';
import { logger } from '../logger.js';
import { getBaseUrl } from '../shared.js';
import { economy } from './economy.js';

const CHECKOUT_URL = 'https://api.stripe.com/v1/checkout/sessions';
const PRICES_URL = 'https://api.stripe.com/v1/prices';
/** The first version with Managed Payments, where Stripe is the seller and handles the taxes. */
const STRIPE_VERSION = '2025-03-31.basil';
const STRIPE_TIMEOUT_MS = 15_000;
/** Short, because the offer waits for the prices, and the host keeps a function for a read in the background. */
const PRICE_TIMEOUT_MS = 3_000;
/** How long a price that cannot be read stays off sale before Stripe is asked again. */
const PRICE_RETRY_MS = 60_000;

/** The credits in one pack. The Stripe price has the amount of money. */
const PACK_CREDITS = 25;

const productId = z.enum(['pass7', 'pass30', 'pass90']);
export type ProductId = z.infer<typeof productId>;

/** What `AI_ECONOMY=v2` sells. */
const PASSES: Readonly<Record<ProductId, { readonly days: number; readonly priceEnv: string }>> = {
  pass7: { days: 7, priceEnv: 'STRIPE_PASS_7_PRICE_ID' },
  pass30: { days: 30, priceEnv: 'STRIPE_PASS_30_PRICE_ID' },
  pass90: { days: 90, priceEnv: 'STRIPE_PASS_90_PRICE_ID' },
};

/** The pass with these days, as our events name it. */
export const passProduct = (days: number): ProductId | undefined =>
  productId.options.find((id) => PASSES[id].days === days);

/** Marks our own sales, because other shops can sell through the same Stripe account. */
const PACK = 'ask-ai-credits';

const RETURN_PATHS = { layout: '/', designer: '/designer', baseplate: '/baseplate' } as const;

/** Where a buyer comes from, which is where Stripe sends them back. Never a whole address. */
export const buyerPlace = z.object({
  tool: z.enum(['layout', 'designer', 'baseplate']),
  /** The open design, by the `id` of the designer's address. */
  design: z
    .string()
    .regex(/^[\w-]{1,64}$/)
    .optional(),
});
export type BuyerPlace = z.infer<typeof buyerPlace>;

/** With no `product`, the order is for the pack of credits. */
export type Order = BuyerPlace & {
  readonly product?: ProductId | undefined;
  /** What starts by itself in the tab of the buyer after the payment. */
  readonly waits?: 'trace' | 'question' | undefined;
};

const passOrder = buyerPlace.extend({
  product: productId,
  waits: z.enum(['trace', 'question']).optional(),
});

/** Only `v2` has more than one thing to sell, so only there an order names a product. */
export const readOrder = (body: unknown): z.ZodSafeParseResult<Order> =>
  (economy() === 'v2' ? passOrder : buyerPlace).safeParse(body);

/**
 * The address says which way back it was. `credits` opens the panel again in
 * the tab that left. `supporter` is for a tab of its own, which only tells the
 * tab where the buyer works.
 */
function returnUrl({ tool, design, product, waits }: Order, paid: boolean): string {
  const url = new URL(RETURN_PATHS[tool], getBaseUrl());
  if (tool === 'designer' && design !== undefined) url.searchParams.set('id', design);
  if (product === undefined) url.searchParams.set('credits', paid ? 'bought' : 'cancelled');
  else url.searchParams.set('supporter', paid ? 'paid' : 'cancelled');
  if (paid && waits !== undefined) url.searchParams.set('waits', waits);
  return url.href;
}

interface Listing {
  readonly priceEnv: string;
  /** What the webhook gives for it, by the names in the metadata of the session. */
  readonly bought: Readonly<Record<string, string>>;
}

function listingOf(product: ProductId | undefined): Listing | null {
  if (economy() === 'v1') {
    const bought = { credits: String(PACK_CREDITS) };
    return product === undefined ? { priceEnv: 'STRIPE_CREDITS_PRICE_ID', bought } : null;
  }
  if (product === undefined) return null;
  const { days, priceEnv } = PASSES[product];
  return { priceEnv, bought: { product, passDays: String(days) } };
}

interface Sale extends Pick<Listing, 'bought'> {
  readonly secret: string;
  readonly price: string;
}

/** Null: this economy does not sell it, or Stripe is not set up for it. */
function saleOf(product: ProductId | undefined): Sale | null {
  const listing = listingOf(product);
  const secret = process.env.STRIPE_SECRET_KEY;
  const price = listing && process.env[listing.priceEnv];
  // Without the webhook's secret a buyer would pay and get nothing.
  return secret && price && process.env.STRIPE_WEBHOOK_SECRET
    ? { secret, price, bought: listing.bought }
    : null;
}

/** Payments can arrive, so an account can have credits, also while the sale is closed. */
export const creditsConfigured = (): boolean => Boolean(process.env.STRIPE_WEBHOOK_SECRET);

/** `staff` sells to the staff accounts only. */
function sellsTo(userId: string | null): boolean {
  const flag = process.env.ASK_AI_CREDITS_ENABLED;
  return flag === 'true' || (flag === 'staff' && userId !== null && isStaff(userId));
}

/** Whether a pass is on sale for this account, or with no `product` the pack of credits. */
export const onSale = (userId: string | null, product?: ProductId): boolean =>
  sellsTo(userId) && saleOf(product) !== null;

const stripeError = z.object({
  error: z.object({
    type: z.string().optional(),
    code: z.string().optional(),
    param: z.string().optional(),
  }),
});

/** An amount in the smallest unit of its currency. */
const money = z.object({
  unit_amount: z.number().int().positive(),
  currency: z.string().length(3),
});

export interface PassForSale {
  readonly id: ProductId;
  readonly days: number;
  readonly price: { readonly amount: number; readonly currency: string };
}

async function readAmount({ secret, price }: Sale): Promise<PassForSale['price']> {
  const response = await fetch(`${PRICES_URL}/${encodeURIComponent(price)}`, {
    headers: { Authorization: `Bearer ${secret}`, 'Stripe-Version': STRIPE_VERSION },
    signal: AbortSignal.timeout(PRICE_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`Stripe answered ${response.status}`);
  const { unit_amount: amount, currency } = money.parse(await response.json());
  return { amount, currency };
}

interface PriceRead {
  /** Null: Stripe did not give it. Never rejects. */
  readonly amount: Promise<PassForSale['price'] | null>;
  /** What Stripe last answered, also while a later read runs. Undefined: no answer yet. */
  settled: PassForSale['price'] | null | undefined;
  reading: boolean;
  retryAt: number;
}

// The amount of a Stripe price never changes: another amount is another price.
const priceReads = new Map<string, PriceRead>();

function priceRead(id: ProductId, sale: Sale): PriceRead {
  const known = priceReads.get(sale.price);
  if (known !== undefined && Date.now() < known.retryAt) return known;
  const read: PriceRead = {
    amount: readAmount(sale)
      .catch((caught: unknown) => {
        logger.error('A price of a pass cannot be read', { product: id, error: String(caught) });
        read.retryAt = Date.now() + PRICE_RETRY_MS;
        return null;
      })
      .then((amount) => {
        read.settled = amount;
        read.reading = false;
        return amount;
      }),
    settled: known?.settled,
    reading: true,
    retryAt: Infinity,
  };
  priceReads.set(sale.price, read);
  return read;
}

function salesFor(userId: string | null): (readonly [ProductId, Sale])[] {
  if (!sellsTo(userId)) return [];
  return productId.options.flatMap((id) => {
    const sale = saleOf(id);
    return sale === null ? [] : [[id, sale] as const];
  });
}

export interface PassSaleNow {
  readonly onSale: boolean;
  /** The reads that still run, for the host to keep the function for. Null: none. Never rejects. */
  readonly reading: Promise<unknown> | null;
}

/**
 * Whether this account can buy a pass, with no wait for Stripe. A price that
 * Stripe has not answered for yet counts as on sale, as the configuration
 * says, and its read starts here.
 */
export function passSaleNow(userId: string | null): PassSaleNow {
  const reads = salesFor(userId).map(([id, sale]) => priceRead(id, sale));
  const running = reads.filter((read) => read.reading);
  return {
    onSale: reads.some((read) => read.settled !== null),
    reading: running.length === 0 ? null : Promise.all(running.map((read) => read.amount)),
  };
}

/** The passes that this account can buy now, with what Stripe charges for each. */
export async function passesForSale(userId: string | null): Promise<PassForSale[]> {
  const read = salesFor(userId).map(async ([id, sale]): Promise<PassForSale | null> => {
    const price = await priceRead(id, sale).amount;
    return price && { id, days: PASSES[id].days, price };
  });
  return (await Promise.all(read)).filter((pass) => pass !== null);
}

/**
 * Opens Stripe's payment page. With `email`, the page shows that address and the
 * buyer cannot change it there, so the caller gives only one that the account
 * owns. The purchase stays tied to `userId`.
 */
export async function createCheckout(
  userId: string,
  order: Order,
  email?: string
): Promise<string> {
  const sale = saleOf(order.product);
  if (sale === null) throw new Error('Stripe is not configured');
  const metadata = Object.fromEntries(
    Object.entries(sale.bought).map(([name, value]) => [`metadata[${name}]`, value] as const)
  );
  const ask = async (address?: string): Promise<{ ok: boolean; status: number; body: unknown }> => {
    const response = await fetch(CHECKOUT_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${sale.secret}`,
        'Content-Type': 'application/x-www-form-urlencoded',
        'Stripe-Version': STRIPE_VERSION,
      },
      body: new URLSearchParams({
        mode: 'payment',
        'managed_payments[enabled]': 'true',
        'line_items[0][price]': sale.price,
        'line_items[0][quantity]': '1',
        client_reference_id: userId,
        // Stripe takes no `customer` beside this one, and none is sent.
        ...(address === undefined ? {} : { customer_email: address }),
        'metadata[pack]': PACK,
        ...metadata,
        success_url: returnUrl(order, true),
        cancel_url: returnUrl(order, false),
      }),
      signal: AbortSignal.timeout(STRIPE_TIMEOUT_MS),
    });
    const body: unknown = await response.json().catch(() => null);
    return { ok: response.ok, status: response.status, body };
  };
  const refusal = (body: unknown) => stripeError.safeParse(body).data?.error ?? {};
  let answer = await ask(email);
  // An address that Stripe refuses must not close the sale: the buyer types one, as before.
  if (!answer.ok && email !== undefined && refusal(answer.body).param === 'customer_email') {
    answer = await ask();
  }
  if (!answer.ok) {
    // Stripe's message is left out, because it can hold a part of the key.
    const { type, code } = refusal(answer.body);
    throw new Error(['Stripe answered', answer.status, type, code].filter(Boolean).join(' '));
  }
  return z.object({ url: z.url() }).parse(answer.body).url;
}

const SIGNATURE_AGE_SECONDS = 5 * 60;

/** Checks Stripe's signature on the exact bytes of a webhook. The age stops a replay of an old one. */
export function isSignedByStripe(
  body: string,
  header: string | null,
  secret: string,
  now = Date.now()
): boolean {
  const entries = (header ?? '').split(',');
  const time = entries.find((entry) => entry.startsWith('t='))?.slice(2) ?? '';
  if (!/^\d+$/.test(time)) return false;
  if (Math.abs(now / 1000 - Number(time)) > SIGNATURE_AGE_SECONDS) return false;
  const expected = createHmac('sha256', secret).update(`${time}.${body}`).digest();
  return entries.some((entry) => {
    if (!entry.startsWith('v1=')) return false;
    const signature = Buffer.from(entry.slice(3), 'hex');
    return signature.length === expected.length && timingSafeEqual(signature, expected);
  });
}

const eventSchema = z.object({ type: z.string(), data: z.object({ object: z.unknown() }) });

const count = z.coerce.number().int().positive();
const ourSale = z.object({
  payment_status: z.string(),
  payment_intent: z.string(),
  client_reference_id: z.string(),
  metadata: z.union([
    z.object({ pack: z.literal(PACK), credits: count }),
    z.object({ pack: z.literal(PACK), passDays: count }),
  ]),
});

const refundedCharge = z.object({
  amount: z.number().positive(),
  amount_refunded: z.number().nonnegative(),
  payment_intent: z.string(),
});

export type SaleEvent =
  | {
      readonly kind: 'paid';
      readonly id: string;
      readonly userId: string;
      readonly credits: number;
    }
  | {
      readonly kind: 'pass';
      readonly id: string;
      readonly userId: string;
      readonly days: number;
    }
  | { readonly kind: 'refunded'; readonly id: string; readonly share: number };

/** What a signed webhook means for credits and passes. Null for the sale of another product, or an event of no interest. */
export function saleEvent(body: string): SaleEvent | null {
  const { type, data } = eventSchema.parse(JSON.parse(body));
  if (type === 'charge.refunded') {
    const charge = refundedCharge.safeParse(data.object);
    if (!charge.success) return null;
    const { amount, amount_refunded: refunded, payment_intent: id } = charge.data;
    return { kind: 'refunded', id, share: refunded / amount };
  }
  // A bank transfer completes the checkout before the money arrives, and sends the second event later.
  if (
    type !== 'checkout.session.completed' &&
    type !== 'checkout.session.async_payment_succeeded'
  ) {
    return null;
  }
  const sale = ourSale.safeParse(data.object);
  if (!sale.success || sale.data.payment_status !== 'paid') return null;
  const { payment_intent: id, client_reference_id: userId, metadata } = sale.data;
  if ('passDays' in metadata) return { kind: 'pass', id, userId, days: metadata.passDays };
  return { kind: 'paid', id, userId, credits: metadata.credits };
}
