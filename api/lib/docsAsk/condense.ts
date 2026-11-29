import type Anthropic from '@anthropic-ai/sdk';
import { logger } from '../logger.js';
import type { RoundBudget } from './agent.js';
import { clientToolsFor } from './clientTools.js';
import { compactTurn, withoutThinking } from './compact.js';
import type { AskCorpus } from './corpus.js';
import {
  TURN_VERSION,
  rebuildMessages,
  summaryMessages,
  summarySignature,
  turnSignature,
} from './history.js';
import type { ChatSummary, StoredTurn, TurnFields } from './history.js';
import { estimateTokens, requestTokens } from './size.js';
import { transcriptOf, writeSummary } from './summary.js';
import type { Generation } from './traces.js';
import type { Door, ToolRunner } from './tools.js';

export interface CondenseInput {
  readonly client: Anthropic;
  /** The key and the chat that the summary and the kept turns are signed for. */
  readonly key: string;
  readonly sessionId: string;
  readonly corpus: AskCorpus;
  readonly run: ToolRunner;
  readonly localeOf: (locale: string) => string;
  readonly tools: readonly Anthropic.Beta.BetaToolUnion[];
  /** The door that signed the chat, whose tools and context rebuild it. */
  readonly door: Door;
  /** The verified chat, with more turns than it keeps. */
  readonly turns: readonly StoredTurn[];
  /** The last turns, kept word for word: KEEP_TURNS in place, none for a carry. */
  readonly keep: number;
  readonly previous: ChatSummary | undefined;
  readonly focus?: string;
  readonly budget: RoundBudget;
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
  | { readonly ok: false; readonly reason: 'resting' | 'failed' };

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
    v: TURN_VERSION,
    messages: withoutThinking(compact?.messages ?? turn.messages),
    ...(results !== undefined && results.length > 0 ? { results } : {}),
    ...(compact !== null || turn.compact === true ? { compact: true as const } : {}),
  };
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
  const transcript = transcriptOf(input.previous?.text ?? null, rebuild(earlier));
  if (!(await input.budget.reserve(estimateTokens(transcript))))
    return { ok: false, reason: 'resting' };
  let written: Awaited<ReturnType<typeof writeSummary>>;
  try {
    written = await writeSummary(input.client, transcript, input.focus, input.signal);
    await input.budget.charge(written.costUsd);
  } catch (caught) {
    const spent = (caught as { costUsd?: unknown }).costUsd;
    if (typeof spent === 'number') await input.budget.charge(spent);
    logger.error('Docs ask compaction failed', {
      error: caught instanceof Error ? caught.message : String(caught),
    });
    return { ok: false, reason: 'failed' };
  } finally {
    await input.budget.release();
  }
  const copies = turns.slice(cut).map((turn) => keptCopy(turn, door, run));
  const used = requestTokens(corpus, input.tools, [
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
