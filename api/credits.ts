import type { VercelRequest, VercelResponse } from '@vercel/node';
import { ALLOWANCE_A_DAY, ALLOWANCE_START, economy } from './_lib/credits/economy.js';
import { createCheckout, onSale, passesForSale, readOrder } from './_lib/credits/stripe.js';
import { supporterField } from './_lib/docsAsk/allowance.js';
import { logger } from './_lib/logger.js';
import { requireMethod } from './_lib/method.js';
import { checkRateLimit, getClientIP } from './_lib/rateLimit.js';
import { readOptionalSession, requireSession } from './_lib/session.js';
import { ErrorCode, rateLimited, sendError, serviceUnavailable } from './_lib/shared.js';

/** What is on sale, and the Supporter time of the asker. The app asks again while a buyer pays. */
async function readOffer(req: VercelRequest, res: VercelResponse): Promise<void> {
  const rate = await checkRateLimit(getClientIP(req), 'credits.read');
  if (!rate.allowed) {
    rateLimited(res, rate.retryAfterSeconds);
    return;
  }
  const session = await readOptionalSession(req);
  const passes = passesForSale(session?.userId ?? null);
  // The sheet shows the amounts, so its sale is what Stripe gave, and not what is configured.
  const anyPass = passes.then(
    (found) => found.length > 0,
    () => false
  );
  const [products, supporter] = await Promise.all([
    passes,
    // `trace`: `checkout.ts` reads this answer in traces.
    supporterField(req, 'trace', { onSale: anyPass }),
  ]);
  res.status(200).json({ products, start: ALLOWANCE_START, aDay: ALLOWANCE_A_DAY, ...supporter });
}

/**
 * POST starts a payment, and answers with the address of Stripe's page. Under
 * `v2`, GET answers with what is on sale and the asker's Supporter time.
 *
 * The credits or the pass come from `stripe-webhook.ts`, never from the page that a buyer returns to.
 */
export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  if (!requireMethod(req, res, economy() === 'v2' ? ['GET', 'POST'] : ['POST'])) return;
  res.setHeader('Cache-Control', 'private, no-store');
  if (req.method === 'GET') {
    await readOffer(req, res);
    return;
  }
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
