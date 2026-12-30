import type { VercelRequest, VercelResponse } from '@vercel/node';
import { buyerPlace, createCheckout, onSale } from './_lib/credits/stripe.js';
import { logger } from './_lib/logger.js';
import { requireMethod } from './_lib/method.js';
import { checkRateLimit } from './_lib/rateLimit.js';
import { requireSession } from './_lib/session.js';
import { ErrorCode, rateLimited, sendError, serviceUnavailable } from './_lib/shared.js';

/**
 * Starts a payment, and answers with the address of Stripe's page.
 *
 * The credits come from `stripe-webhook.ts`, never from the page that a buyer returns to.
 */
export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  if (!requireMethod(req, res, ['POST'])) return;
  res.setHeader('Cache-Control', 'private, no-store');
  const session = await requireSession(req, res);
  if (!session) return;
  if (!onSale(session.userId)) {
    serviceUnavailable(res, 'Credits are not on sale.');
    return;
  }
  const from = buyerPlace.safeParse(req.body);
  if (!from.success) {
    sendError(res, 400, ErrorCode.VALIDATION_ERROR, 'Unknown tool.');
    return;
  }
  const rate = await checkRateLimit(session.userId, 'credits.checkout');
  if (!rate.allowed) {
    rateLimited(res, rate.retryAfterSeconds);
    return;
  }
  try {
    res.status(200).json({ url: await createCheckout(session.userId, from.data) });
  } catch (error) {
    logger.error('credits checkout failed', { error: String(error) });
    sendError(res, 502, ErrorCode.SERVER_ERROR, 'The payment page did not open.');
  }
}
