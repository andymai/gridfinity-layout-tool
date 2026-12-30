import type { VercelRequest, VercelResponse } from '@vercel/node';
import { readCredits } from './_lib/credits/ledger.js';
import { createCheckout, isReturnTool, onSale, PACK_CREDITS } from './_lib/credits/stripe.js';
import { logger } from './_lib/logger.js';
import { requireMethod } from './_lib/method.js';
import { checkRateLimit, getRedis } from './_lib/rateLimit.js';
import { checkCsrfDefense, readOptionalSession, requireSession } from './_lib/session.js';
import { ErrorCode, rateLimited, sendError, serviceUnavailable } from './_lib/shared.js';

/**
 * GET: whether Ask AI credits are on sale, and the credits of the signed-in account.
 * POST `{ tool }`: starts a payment, and answers with the address of Stripe's page.
 *
 * The credits come from `stripe-webhook.ts`, never from the page that a buyer returns to.
 */
export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  if (!requireMethod(req, res, ['GET', 'POST'])) return;
  res.setHeader('Cache-Control', 'private, no-store');
  await (req.method === 'POST' ? buy(req, res) : status(req, res));
}

async function status(req: VercelRequest, res: VercelResponse): Promise<void> {
  if (!checkCsrfDefense(req, res)) return;
  const session = await readOptionalSession(req);
  const sale = { onSale: onSale(session?.userId ?? null), pack: PACK_CREDITS };
  const redis = getRedis();
  if (session === null || redis === null) {
    res.status(200).json({ ...sale, signedIn: session !== null, credits: 0 });
    return;
  }
  const rate = await checkRateLimit(session.userId, 'credits.read');
  if (!rate.allowed) {
    rateLimited(res, rate.retryAfterSeconds);
    return;
  }
  try {
    const credits = await readCredits(redis, session.userId);
    res.status(200).json({ ...sale, signedIn: true, credits });
  } catch (error) {
    logger.error('credits read failed', { error: String(error) });
    serviceUnavailable(res);
  }
}

async function buy(req: VercelRequest, res: VercelResponse): Promise<void> {
  const session = await requireSession(req, res);
  if (!session) return;
  if (!onSale(session.userId)) {
    serviceUnavailable(res, 'Credits are not on sale.');
    return;
  }
  const { tool } = (req.body ?? {}) as { tool?: unknown };
  if (!isReturnTool(tool)) {
    sendError(res, 400, ErrorCode.VALIDATION_ERROR, 'Unknown tool.');
    return;
  }
  const rate = await checkRateLimit(session.userId, 'credits.checkout');
  if (!rate.allowed) {
    rateLimited(res, rate.retryAfterSeconds);
    return;
  }
  try {
    res.status(200).json({ url: await createCheckout(session.userId, tool) });
  } catch (error) {
    logger.error('credits checkout failed', { error: String(error) });
    sendError(res, 502, ErrorCode.SERVER_ERROR, 'The payment page did not open.');
  }
}
