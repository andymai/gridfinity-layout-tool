import { randomUUID } from 'crypto';
import type { VercelRequest } from '@vercel/node';
import { holdCredits, readCredits, returnCredits, settleCredits } from '../credits/ledger.js';
import { creditsConfigured, onSale } from '../credits/stripe.js';
import { getRedis } from '../rateLimit.js';
import { readOptionalSession } from '../session.js';
import { paidRests } from './budget.js';
import type { Level } from './levels.js';
import type { Door } from './tools.js';

/** The credits that one question uses. Quick has no price, because it is always free. */
const PRICES: Readonly<Partial<Record<Level, number>>> = { standard: 1, deep: 2 };

/** A question that credits pay for. */
export interface Paid {
  readonly credits: number;
  /** Ends the payment: `used` of its credits are gone, and the others go back. */
  readonly settle: (used: number) => Promise<void>;
}

export interface Payer {
  /** Null: the account has too few credits. */
  readonly take: () => Promise<Paid | null>;
}

/**
 * Who pays for a question. Null when the reader did not agree to its price, or
 * did not sign in: the panel shows the price before it sends `credits`.
 */
export async function payerOf(
  req: VercelRequest,
  door: Door,
  asked: { readonly level?: Level | undefined; readonly credits?: number | undefined }
): Promise<Payer | 'resting' | null> {
  const credits = PRICES[asked.level ?? 'standard'];
  if (door !== 'app' || credits === undefined || (asked.credits ?? 0) < credits) return null;
  const session = await readOptionalSession(req);
  const redis = getRedis();
  if (session === null || redis === null) return null;
  if (await paidRests(redis)) return 'resting';
  const { userId } = session;
  return {
    async take() {
      const id = randomUUID();
      if (!(await holdCredits(redis, userId, { id, credits }))) return null;
      return { credits, settle: (used) => settleCredits(redis, userId, id, used) };
    },
  };
}

/**
 * The payment of a turn that waited for the reader's browser. Its credits were
 * used when it began to wait, or a reader could take the change that it
 * proposes and never come back. So a failure gives them back here.
 */
export async function resumedPayment(req: VercelRequest, credits: number): Promise<Paid> {
  const session = await readOptionalSession(req);
  const redis = getRedis();
  return {
    credits,
    async settle(used) {
      if (session && redis) await returnCredits(redis, session.userId, credits - used);
    },
  };
}

/** An account with credits can still condense its chat when the free money is used up. */
export async function paidPool(req: VercelRequest, door: Door): Promise<'paid' | null> {
  const session = door === 'app' && creditsConfigured() ? await readOptionalSession(req) : null;
  const redis = getRedis();
  if (session === null || redis === null || (await paidRests(redis))) return null;
  return (await readCredits(redis, session.userId)) > 0 ? 'paid' : null;
}

/** For the panel: the sale, and what the account has. Absent for a reader whom credits do not concern. */
export async function creditStatus(req: VercelRequest): Promise<{
  credits?: { onSale: boolean; left: number; open: boolean };
}> {
  const redis = getRedis();
  if (redis === null || !creditsConfigured()) return {};
  const session = await readOptionalSession(req);
  const sale = onSale(session?.userId ?? null);
  const left = session === null ? 0 : await readCredits(redis, session.userId);
  if (!sale && left === 0) return {};
  return { credits: { onSale: sale, left, open: !(await paidRests(redis)) } };
}
