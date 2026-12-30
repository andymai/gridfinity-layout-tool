import type Anthropic from '@anthropic-ai/sdk';
import { logger } from '../logger.js';
import { clientToolsFor } from './clientTools.js';
import { KEEP_TURNS, compactTurn, withoutThinking } from './compact.js';
import type { AskCorpus } from './corpus.js';
import { failureCode, failureDetail } from './failure.js';
import type { FailureCode } from './failure.js';
import {
  TURN_VERSION,
  rebuildMessages,
  summaryMessages,
  summarySignature,
  turnSignature,
} from './history.js';
import type { ChatSummary, StoredTurn, TurnFields } from './history.js';
import { signedTokens } from './prepare.js';
import { MAX_BODY_BYTES, SIZE_BUDGET_TOKENS, estimateTokens, requestTokens } from './size.js';
import { onAccounts } from './spare.js';
import type { Account } from './spare.js';
import { transcriptOf, writeSummary } from './summary.js';
import type { WrittenSummary } from './summary.js';
import type { Generation } from './traces.js';
import type { Door, ToolRunner } from './tools.js';

export interface CondenseInput {
  /** What can pay for the summary call, in the order to try it. */
  readonly accounts: readonly Account[];
  /** The key and the chat that the summary and the kept turns are signed for. */
  readonly key: string;
  readonly sessionId: string;
  readonly corpus: AskCorpus;
  readonly run: ToolRunner;
  readonly localeOf: (locale: string) => string;
  readonly tools: readonly Anthropic.Beta.BetaToolUnion[];
  /** The door that signed the chat, whose tools and context rebuild it. */
  readonly door: Door;
  /** The door of the condensed chat, whose head its size counts: another one for a carry. */
  readonly to: Door;
  /** The verified chat, with more turns than it keeps. */
  readonly turns: readonly StoredTurn[];
  /** The last turns, kept word for word: KEEP_TURNS in place, none for a carry. */
  readonly keep: number;
  readonly previous: ChatSummary | undefined;
  readonly focus?: string;
  /** Ends the summary call at a deadline; the reader leaving does not end it. */
  readonly signal?: AbortSignal;
}

export type CondenseResult =
  | {
      readonly ok: true;
      readonly summary: ChatSummary;
      /** The kept turns, signed again as a chain from the summary. */
      readonly turns: StoredTurn[];
      /** The estimated tokens of the chat after it, which the summary also signs. */
      readonly used: number;
      readonly condensed: number;
      readonly generation: Generation;
    }
  | { readonly ok: false; readonly reason: 'resting' }
  | { readonly ok: false; readonly reason: 'failed'; readonly code: FailureCode };

/**
 * A kept turn now follows the summary. Its thinking was bound to the turns
 * that the summary replaced, so it goes, and so does its token count, which
 * measured the chat before it condensed.
 */
function keptCopy(turn: StoredTurn, door: Door, run: ToolRunner): TurnFields {
  const compact =
    door === 'app' && turn.compact !== true ? compactTurn(turn, run, clientToolsFor(door)) : null;
  const results = compact?.results ?? turn.results;
  return {
    question: turn.question,
    page: turn.page,
    locale: turn.locale,
    ...(turn.command === undefined ? {} : { command: turn.command }),
    ...(turn.photo === undefined ? {} : { photo: turn.photo }),
    ...(turn.onScreen === undefined ? {} : { onScreen: turn.onScreen }),
    v: TURN_VERSION,
    messages: withoutThinking(compact?.messages ?? turn.messages),
    ...(results !== undefined && results.length > 0 ? { results } : {}),
    ...(compact !== null || turn.compact === true ? { compact: true as const } : {}),
  };
}

// The kept turns may fill at most this share of each limit, so the condensed
// chat leaves room for the summary and the next turns, far under the 90% at
// which the panel condenses again.
const KEPT_SHARE = 0.5;

/**
 * How many of the last turns stay word for word: KEEP_TURNS, fewer when those
 * alone would fill too much, and none as a last resort, so that a chat of a
 * few huge turns still condenses into the summary alone.
 */
export function keptTurns(
  chat: { readonly turns: readonly StoredTurn[]; readonly summary: ChatSummary | undefined },
  door: Door,
  run: ToolRunner,
  corpus: AskCorpus,
  tools: readonly Anthropic.Beta.BetaToolUnion[],
  localeOf: (locale: string) => string
): number {
  const { turns } = chat;
  // An app turn's count covers its full round, but its copy keeps trimmed tool
  // results, so the count can be far over the replay. prepareChat takes the
  // larger one, and only a new summary resets it, so one turn must condense.
  const over = signedTokens(turns, chat.summary) > SIZE_BUDGET_TOKENS * KEPT_SHARE;
  for (let keep = Math.min(KEEP_TURNS, turns.length - (over ? 1 : 0)); keep > 0; keep--) {
    const copies = turns.slice(turns.length - keep).map((turn) => keptCopy(turn, door, run));
    const signed = copies.map((copy) => ({ ...copy, signature: '' })) as StoredTurn[];
    const rebuilt = rebuildMessages(
      corpus,
      signed,
      run,
      localeOf,
      () => true,
      clientToolsFor(door),
      door
    );
    const tokens = requestTokens(corpus, door, tools, rebuilt);
    const bytes = Buffer.byteLength(JSON.stringify(signed));
    if (tokens <= SIZE_BUDGET_TOKENS * KEPT_SHARE && bytes <= MAX_BODY_BYTES * KEPT_SHARE) {
      return keep;
    }
  }
  return 0;
}

/**
 * All but the kept turns go to the summary call. The summary starts a new
 * chain for the chat, and the kept turns chain from it, with one signed count
 * for the whole condensed chat.
 */
export async function condenseChat(input: CondenseInput): Promise<CondenseResult> {
  const { corpus, run, door, turns, key, sessionId } = input;
  const rebuild = (part: readonly StoredTurn[]) =>
    rebuildMessages(corpus, part, run, input.localeOf, () => true, clientToolsFor(door), door);
  const cut = turns.length - input.keep;
  const earlier = turns.slice(0, cut);
  const transcript = transcriptOf(
    input.previous?.text ?? null,
    earlier.map((turn) => ({
      messages: rebuild([turn]),
      command: turn.command,
      onScreen: turn.onScreen,
    }))
  );
  const summarize = async ({ client, budget, failed }: Account): Promise<WrittenSummary> => {
    try {
      const done = await writeSummary(client, transcript, input.focus, input.signal);
      await budget.charge(done.costUsd);
      return failed ? { ...done, generation: { ...done.generation, spare: true } } : done;
    } catch (caught) {
      const spent = (caught as { costUsd?: unknown }).costUsd;
      if (typeof spent === 'number') await budget.charge(spent);
      throw caught;
    }
  };
  let written: WrittenSummary | null;
  try {
    written = await onAccounts(input.accounts, estimateTokens(transcript), summarize);
  } catch (caught) {
    logger.error('Docs ask compaction failed', {
      error: failureDetail(caught),
    });
    return { ok: false, reason: 'failed', code: failureCode(caught) };
  }
  if (written === null) return { ok: false, reason: 'resting' };
  const copies = turns.slice(cut).map((turn) => keptCopy(turn, door, run));
  const used = requestTokens(corpus, input.to, input.tools, [
    ...summaryMessages({ text: written.text, signature: '' }),
    ...rebuild(copies.map((copy) => ({ ...copy, signature: '' })) as StoredTurn[]),
  ]);
  const fields = { text: written.text, tokens: used };
  const summary = { ...fields, signature: summarySignature(key, fields, sessionId) };
  let previous = summary.signature;
  const kept = copies.map((copy) => {
    const signature = turnSignature(key, copy, previous);
    previous = signature;
    return { ...copy, signature };
  }) as StoredTurn[];
  return {
    ok: true,
    summary,
    turns: kept,
    used,
    condensed: earlier.length,
    generation: written.generation,
  };
}
