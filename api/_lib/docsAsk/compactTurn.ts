import { randomUUID } from 'crypto';
import Anthropic from '@anthropic-ai/sdk';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { checkRateLimit, getClientIP } from '../rateLimit.js';
import { ErrorCode, rateLimited, sendError, serviceUnavailable } from '../shared.js';
import { changesOn, doorOf } from './access.js';
import { condenseChat, keptTurns } from './condense.js';
import type { CondenseResult } from './condense.js';
import { restBody, withPass } from './dayLimits.js';
import { MAX_CHAT_TURNS, checkChain, compactRequestSchema } from './history.js';
import { turnKey } from './keys.js';
import { condensePayer } from './paid.js';
import { toolRunner } from './prepare.js';
import { repeated, tooLong } from './replies.js';
import { chatSize } from './size.js';
import { freeAccounts } from './spare.js';
import type { Account } from './spare.js';
import type { Asker } from './streamTurn.js';
import { toolDefinitions } from './tools.js';
import { sendCompactionTrace } from './traces.js';

// The function stops at 120 s (vercel.json). A summary call that the reader
// left runs on, so that its true usage is charged, and ends before that limit
// so that its charge still lands.
const SUMMARY_DEADLINE_MS = 100_000;

/**
 * Compaction in place: all but the last KEEP_TURNS signed turns become one
 * summary turn that the model writes and the server signs, so a panel can
 * never send a summary of its own. It runs as its own request, apart from any
 * answer, and counts against its own rate limit and the door's cap. A carry
 * verifies the chat with its own door's key and root, and condenses all of it
 * into a summary for the new chat. The size budget does not gate it: it is
 * what brings a chat back under the budget.
 */
export async function handleCompact(
  req: VercelRequest,
  res: VercelResponse,
  who: Asker
): Promise<VercelResponse> {
  const door = doorOf((req.body as { door?: unknown } | undefined)?.door);
  const bucket = door === 'app' ? 'app.compact' : 'docs.compact';
  const limit = await checkRateLimit(getClientIP(req), bucket);
  if (!limit.allowed)
    return rateLimited(res, limit.retryAfterSeconds, 'Too many requests. Try again later.');
  const body = compactRequestSchema.safeParse(req.body);
  if (!body.success) return sendError(res, 400, ErrorCode.VALIDATION_ERROR, 'Invalid compaction');
  const { sessionId, summary, turns, from } = body.data;
  const origin = from ?? { door, sessionId };
  if (turns.length > MAX_CHAT_TURNS) return tooLong(res);
  const key = turnKey(door);
  const originKey = turnKey(origin.door);
  if (key === null || originKey === null)
    return serviceUnavailable(res, 'Ask AI is not available.');
  const rested = async (): Promise<VercelResponse> =>
    res.status(429).json(withPass(restBody('RESTING'), await who.supporter()));
  const free = await freeAccounts(door, who.paced);
  const takePaid = free.length === 0 ? await condensePayer(req, door, who.paced) : null;
  if (free.length === 0 && takePaid === null) return rested();
  const chain = checkChain(originKey, origin.sessionId, summary, turns);
  if (chain.repeated) return repeated(res);
  if (chain.dropped > 0 && chain.turns.length === 0 && chain.summary === undefined) {
    return res
      .status(409)
      .json({ error: 'The chat no longer verifies. Start a new chat.', code: 'UNVERIFIED' });
  }
  // A carry, or a chat that lost a turn, condenses all of it: kept turns
  // would no longer line up with the panel's.
  const whole = from !== undefined || chain.dropped > 0;
  const verified = chain.turns;
  // The source chat's tool rounds run again under its own door's rules.
  const { source, run } = await toolRunner(verified, verified.at(-1)?.locale ?? 'en', origin.door);
  const tools = toolDefinitions(source.corpus, changesOn(door), door);
  const localeOf = (locale: string) => source.locale(locale);
  const keep = whole ? 0 : keptTurns(chain, origin.door, run, source.corpus, tools, localeOf);
  if (verified.length <= keep && !(whole && chain.summary)) {
    return res
      .status(409)
      .json({ error: 'The chat has nothing to condense yet.', code: 'NOTHING_TO_CONDENSE' });
  }
  const signal = AbortSignal.timeout(SUMMARY_DEADLINE_MS);
  const condense = (accounts: readonly Account[]): Promise<CondenseResult> =>
    condenseChat({
      accounts,
      key,
      door: origin.door,
      to: door,
      sessionId,
      corpus: source.corpus,
      run,
      localeOf,
      tools,
      turns: verified,
      keep,
      previous: chain.summary,
      focus: body.data.focus || undefined,
      signal,
    });
  let result = free.length === 0 ? null : await condense(free);
  // Only a call tells that the spare account has no credit, so the reader's own money can still pay.
  if (result === null || (!result.ok && result.reason === 'resting')) {
    const take = takePaid ?? (await condensePayer(req, door, who.paced));
    const paid = (await take?.()) ?? null;
    if (paid === null) return rested();
    try {
      result = await condense([{ client: new Anthropic(), budget: paid.budget }]);
    } finally {
      await paid.settle();
    }
  }
  if (!result.ok) {
    if (result.reason === 'resting') return rested();
    return res.status(502).json({
      error: 'Ask AI could not condense the chat.',
      code: ErrorCode.SERVER_ERROR,
      kind: result.code,
    });
  }
  if (body.data.analytics) {
    sendCompactionTrace({
      traceId: randomUUID(),
      door,
      sessionId,
      condensed: result.condensed,
      generation: result.generation,
      staff: who.staff,
    });
  }
  res.setHeader('Cache-Control', 'no-store');
  return res.status(200).json({
    summary: result.summary,
    turns: result.turns,
    size: chatSize(result.used),
    ...(chain.dropped > 0 ? { dropped: chain.dropped } : {}),
  });
}
