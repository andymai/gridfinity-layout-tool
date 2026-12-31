import type { VercelRequest, VercelResponse } from '@vercel/node';
import { economy } from './_lib/credits/economy.js';
import { createCheckout, onSale, readOrder } from './_lib/credits/stripe.js';
import { logger } from './_lib/logger.js';
import { requireMethod } from './_lib/method.js';
import { checkRateLimit } from './_lib/rateLimit.js';
import { requireSession } from './_lib/session.js';
import { ErrorCode, rateLimited, sendError, serviceUnavailable } from './_lib/shared.js';

/**
 * Starts a payment, and answers with the address of Stripe's page.
 *
 * The credits or the pass come from `stripe-webhook.ts`, never from the page that a buyer returns to.
 */
export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  if (!requireMethod(req, res, ['POST'])) return;
  res.setHeader('Cache-Control', 'private, no-store');
  const session = await requireSession(req, res);
  if (!session) return;
  const rate = await checkRateLimit(session.userId, 'credits.checkout');
  if (!rate.allowed) {
    rateLimited(res, rate.retryAfterSeconds);
    return;
  }
  const order = readOrder(req.body);
  // A wrong order of `v2` does not say which pass to look for. `v1` has only the pack.
  const knowsProduct = order.success || economy() === 'v1';
  if (knowsProduct && !onSale(session.userId, order.data?.product)) {
    serviceUnavailable(res, 'Credits are not on sale.');
    return;
  }
  if (!order.success) {
    sendError(res, 400, ErrorCode.VALIDATION_ERROR, 'Unknown tool.');
    return;
  }
  try {
    res.status(200).json({ url: await createCheckout(session.userId, order.data) });
  } catch (error) {
    logger.error('credits checkout failed', { error: String(error) });
    sendError(res, 502, ErrorCode.SERVER_ERROR, 'The payment page did not open.');
  }
}
