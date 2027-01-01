import { waitUntil } from '@vercel/functions';
import { grantCredits, grantDays, takeBackCredits, takeBackDays } from './_lib/credits/ledger.js';
import { emailPassBuyer } from './_lib/credits/passEmail.js';
import { saleEvent, isSignedByStripe, passProduct } from './_lib/credits/stripe.js';
import type { SaleEvent } from './_lib/credits/stripe.js';
import { logger } from './_lib/logger.js';
import { checkRateLimit, getRedis } from './_lib/rateLimit.js';
import { captureServerEvent } from './_lib/serverEvents.js';
import { ErrorCode } from './_lib/shared.js';
import type { ErrorCodeType } from './_lib/shared.js';

const done = (body: Record<string, unknown>): Response => Response.json(body);

/** The shape of `sendError`, which writes to the other kind of response. */
const refuse = (
  status: number,
  code: ErrorCodeType,
  error: string,
  headers: Record<string, string> = {},
  more: Record<string, unknown> = {}
): Response => Response.json({ error, code, ...more }, { status, headers });

function rateLimited(retryAfter = 60): Response {
  const headers = { 'Retry-After': String(retryAfter) };
  return refuse(429, ErrorCode.RATE_LIMITED, 'Too many events', headers, { retryAfter });
}

function sendBought(event: Exclude<SaleEvent, { kind: 'refunded' }>): void {
  if (event.kind === 'pass') {
    const { days } = event;
    const bought = { product: passProduct(days), days };
    captureServerEvent('ask_ai_pass_bought', 'stripe-webhook', bought);
  } else {
    captureServerEvent('ask_ai_credits_bought', 'stripe-webhook', { credits: event.credits });
  }
}

/**
 * Stripe tells of a payment or a refund here. It sends an event again until it
 * gets a 2xx, so a failure answers 5xx, and the ledger takes each payment once.
 *
 * It works while credits are not on sale too, because a refund can come later.
 * It is a web handler, because the signature covers the exact bytes of the body.
 */
async function receive(request: Request): Promise<Response> {
  if (request.method !== 'POST') {
    return refuse(405, ErrorCode.METHOD_NOT_ALLOWED, 'Method not allowed', { Allow: 'POST' });
  }
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!secret) return refuse(503, ErrorCode.CONFIGURATION_ERROR, 'Payments are not configured');
  const body = await request.text();
  if (!isSignedByStripe(body, request.headers.get('stripe-signature'), secret)) {
    return refuse(400, ErrorCode.VALIDATION_ERROR, 'Invalid signature');
  }
  try {
    const event = saleEvent(body);
    if (event === null) return done({ ignored: true });
    const redis = getRedis();
    if (!redis) {
      return refuse(503, ErrorCode.SERVICE_UNAVAILABLE, 'Credit store unavailable');
    }
    const rate = await checkRateLimit('stripe', 'stripe.webhook');
    if (!rate.allowed) return rateLimited(rate.retryAfterSeconds);
    if (event.kind === 'refunded') {
      const taken = await takeBackCredits(redis, event.id, event.share);
      if (taken)
        captureServerEvent('ask_ai_credits_refunded', 'stripe-webhook', { credits: taken });
      const pass = await takeBackDays(redis, event.id, event.share);
      if (pass !== null) {
        const { boughtDays, days } = pass;
        const refunded = { product: passProduct(boughtDays), days };
        captureServerEvent('ask_ai_pass_refunded', 'stripe-webhook', refunded);
      }
      return done({ ok: true });
    }
    const grant =
      event.kind === 'pass' ? await grantDays(redis, event) : await grantCredits(redis, event);
    if (grant === 'added') {
      sendBought(event);
      if (event.kind === 'pass') waitUntil(emailPassBuyer(redis, event));
    }
    if (grant === 'no-account') {
      logger.error('Refund this payment: its account was deleted', { payment: event.id });
    }
    return done({ ok: true });
  } catch (error) {
    logger.error('Stripe webhook failed', { error: String(error) });
    return refuse(500, ErrorCode.SERVER_ERROR, 'Failed to record the payment');
  }
}

export default { fetch: receive };
