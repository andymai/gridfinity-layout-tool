import { createHmac, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { isStaff } from '../docsAsk/access.js';
import { getBaseUrl } from '../shared.js';
import { economy } from './economy.js';

const CHECKOUT_URL = 'https://api.stripe.com/v1/checkout/sessions';
/** The first version with Managed Payments, where Stripe is the seller and handles the taxes. */
const STRIPE_VERSION = '2025-03-31.basil';
const STRIPE_TIMEOUT_MS = 15_000;

/** The credits in the old pack. The Stripe price has the amount of money. */
export const PACK_CREDITS = 25;

const productId = z.enum(['credits100', 'pass30', 'pass90']);
export type ProductId = z.infer<typeof productId>;

interface Sale {
  /** The variable with the id of the Stripe price. */
  readonly price: string;
  /** What the webhook grants, by the names in the session's metadata. */
  readonly bought: Readonly<Record<string, string>>;
}

const OLD_PACK: Sale = {
  price: 'STRIPE_CREDITS_PRICE_ID',
  bought: { credits: String(PACK_CREDITS) },
};

/** What `AI_ECONOMY=v2` sells. */
const PRODUCTS: Readonly<Record<ProductId, Sale>> = {
  credits100: {
    price: 'STRIPE_CREDITS_100_PRICE_ID',
    bought: { product: 'credits100', credits: '100' },
  },
  pass30: { price: 'STRIPE_PASS_30_PRICE_ID', bought: { product: 'pass30', passDays: '30' } },
  pass90: { price: 'STRIPE_PASS_90_PRICE_ID', bought: { product: 'pass90', passDays: '90' } },
};

function saleOf(product: ProductId | undefined): Sale | null {
  if (economy() === 'v2') return PRODUCTS[product ?? 'credits100'];
  return product === undefined ? OLD_PACK : null;
}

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

/** With no `product`, the buyer gets credits: the old pack, or `credits100`. */
export const checkoutOrder = buyerPlace.extend({ product: productId.optional() });
export type CheckoutOrder = z.infer<typeof checkoutOrder>;

/** The panel opens again on both ways back, and `credits` tells it which one it was. */
function returnUrl({ tool, design }: BuyerPlace, credits: 'bought' | 'cancelled'): string {
  const url = new URL(RETURN_PATHS[tool], getBaseUrl());
  if (tool === 'designer' && design !== undefined) url.searchParams.set('id', design);
  url.searchParams.set('credits', credits);
  return url.href;
}

interface OpenSale {
  readonly secret: string;
  readonly priceId: string;
  readonly bought: Sale['bought'];
}

/** Null: the product is not a part of this economy, or Stripe is not set up for it. */
function openSale(product: ProductId | undefined): OpenSale | null {
  const sale = saleOf(product);
  const secret = process.env.STRIPE_SECRET_KEY;
  const priceId = sale && process.env[sale.price];
  // Without the webhook's secret a buyer would pay and get nothing.
  return secret && priceId && process.env.STRIPE_WEBHOOK_SECRET
    ? { secret, priceId, bought: sale.bought }
    : null;
}

/** Payments can arrive, so an account can have credits, also while the sale is closed. */
export const creditsConfigured = (): boolean => Boolean(process.env.STRIPE_WEBHOOK_SECRET);

/**
 * Whether a product is on sale for this account, and with no `product` the
 * credits: `staff` sells to the staff accounts only.
 */
export function onSale(userId: string | null, product?: ProductId): boolean {
  if (openSale(product) === null) return false;
  const flag = process.env.ASK_AI_CREDITS_ENABLED;
  return flag === 'true' || (flag === 'staff' && userId !== null && isStaff(userId));
}

const stripeError = z.object({
  error: z.object({ type: z.string().optional(), code: z.string().optional() }),
});

/** Starts a payment and gives the address of Stripe's page for it. */
export async function createCheckout(userId: string, order: CheckoutOrder): Promise<string> {
  const sale = openSale(order.product);
  if (sale === null) throw new Error('Stripe is not configured');
  const bought = Object.fromEntries(
    Object.entries(sale.bought).map(([name, value]) => [`metadata[${name}]`, value] as const)
  );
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
      'line_items[0][price]': sale.priceId,
      'line_items[0][quantity]': '1',
      client_reference_id: userId,
      'metadata[pack]': PACK,
      ...bought,
      success_url: returnUrl(order, 'bought'),
      cancel_url: returnUrl(order, 'cancelled'),
    }),
    signal: AbortSignal.timeout(STRIPE_TIMEOUT_MS),
  });
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    // Stripe's message is left out, because it can hold a part of the key.
    const { type, code } = stripeError.safeParse(body).data?.error ?? {};
    throw new Error(['Stripe answered', response.status, type, code].filter(Boolean).join(' '));
  }
  return z.object({ url: z.url() }).parse(body).url;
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
  // The product's name is not checked: a payment gives what it was sold as, also when we stop
  // selling it.
  metadata: z.union([
    z.object({ pack: z.literal(PACK), credits: count, product: z.string().optional() }),
    z.object({ pack: z.literal(PACK), passDays: count }),
  ]),
});

const refundedCharge = z.object({
  amount: z.number().positive(),
  amount_refunded: z.number().nonnegative(),
  payment_intent: z.string(),
});

export type CreditsEvent =
  | {
      readonly kind: 'paid';
      readonly id: string;
      readonly userId: string;
      readonly credits: number;
      /** Absent for the old pack. */
      readonly product?: string;
    }
  | {
      readonly kind: 'pass';
      readonly id: string;
      readonly userId: string;
      readonly days: number;
    }
  | { readonly kind: 'refunded'; readonly id: string; readonly share: number };

/** What a signed webhook means for credits and passes. Null for a sale of another shop, or an event of no interest. */
export function creditsEvent(body: string): CreditsEvent | null {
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
  const { credits, product } = metadata;
  return { kind: 'paid', id, userId, credits, ...(product === undefined ? {} : { product }) };
}
