import { MAX_CLIENT_RESULTS, clientToolsFor } from './clientTools.js';
import type { StoredResult } from './clientTools.js';
import { MAX_CHAT_TURNS, TURN_VERSION, awaitedCalls, chainHead, turnSignature } from './history.js';
import type { ChatSummary, PendingTurn, StoredTurn } from './history.js';
import { pendingKey, turnKey } from './keys.js';
import { pendingCheck } from './pending.js';
import type { Door } from './tools.js';

export interface PassedRequest {
  readonly door: Door;
  readonly sessionId: string;
  readonly summary: ChatSummary | undefined;
  readonly turns: readonly StoredTurn[];
  /** The envelope of the request that the reader passed with a new question. */
  readonly pending: PendingTurn;
  readonly now: number;
}

/**
 * The signed turn of a request that the reader passed: they asked a new
 * question while it waited for their answer. Each passed call gets a skipped
 * result, so the model reads what it asked or proposed before the new
 * question, which often corrects it. Closing makes no model call, so an
 * expired envelope closes too. A forged envelope, or one signed on another
 * chain, closes nothing, and the question goes on without it.
 */
export function closedTurn(passed: PassedRequest): StoredTurn | null {
  const { door, pending, turns } = passed;
  const key = turnKey(door);
  const envelopeKey = pendingKey(door);
  // The closed turn and the answer to the new question must both fit.
  if (key === null || envelopeKey === null || turns.length + 1 >= MAX_CHAT_TURNS) return null;
  const head = chainHead(passed.sessionId, passed.summary, turns);
  if (pendingCheck(envelopeKey, pending, passed.now, head) === 'forged') return null;
  const awaited = awaitedCalls(pending, clientToolsFor(door));
  if (awaited === null || awaited.length === 0) return null;
  const results: StoredResult[] = [
    ...pending.results,
    ...awaited.map((call) => ({ callId: call.id, status: 'skipped' as const })),
  ];
  if (results.length > MAX_CLIENT_RESULTS) return null;
  const turn = {
    question: pending.question,
    page: pending.page,
    locale: pending.locale,
    ...(pending.command === undefined ? {} : { command: pending.command }),
    ...(pending.photo === undefined ? {} : { photo: pending.photo }),
    ...(pending.onScreen === undefined ? {} : { onScreen: pending.onScreen }),
    v: TURN_VERSION,
    messages: pending.messages,
    results,
    tokens: pending.tokens,
  };
  return { ...turn, signature: turnSignature(key, turn, head) };
}
