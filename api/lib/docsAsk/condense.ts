import type Anthropic from '@anthropic-ai/sdk';
import { logger } from '../logger.js';
import type { RoundBudget } from './agent.js';
import { CLIENT_TOOLS } from './clientTools.js';
import { KEEP_TURNS } from './compact.js';
import type { AskCorpus } from './corpus.js';
import { afterSummary, rebuildMessages, summaryMessages, summarySignature } from './history.js';
import type { ChatSummary, StoredTurn } from './history.js';
import { estimateTokens, requestTokens } from './size.js';
import { transcriptOf, writeSummary } from './summary.js';
import type { Generation } from './traces.js';
import type { Door, ToolRunner } from './tools.js';

export interface CondenseInput {
  readonly client: Anthropic;
  readonly key: string;
  readonly door: Door;
  readonly corpus: AskCorpus;
  readonly run: ToolRunner;
  readonly localeOf: (locale: string) => string;
  readonly tools: readonly Anthropic.Beta.BetaToolUnion[];
  /** Signed turns only, more than KEEP_TURNS of them. */
  readonly turns: readonly StoredTurn[];
  readonly previous: ChatSummary | null;
  readonly focus?: string;
  readonly budget: RoundBudget;
}

export type CondenseResult =
  | {
      readonly ok: true;
      readonly summary: ChatSummary;
      /** The estimated tokens of the chat after it: the summary and the kept turns. */
      readonly used: number;
      readonly condensed: number;
      readonly generation: Generation;
    }
  | { readonly ok: false; readonly reason: 'resting' | 'failed' };

/**
 * All but the last KEEP_TURNS turns go to the summary call. The summary is
 * signed with the door's key and names the turns that it keeps, which replay
 * after it without their thinking.
 */
export async function condenseChat(input: CondenseInput): Promise<CondenseResult> {
  const { corpus, run, door, turns } = input;
  const rebuild = (part: readonly StoredTurn[]) =>
    rebuildMessages(corpus, part, run, input.localeOf, () => true, CLIENT_TOOLS, door);
  const earlier = turns.slice(0, -KEEP_TURNS);
  const kept = turns.slice(-KEEP_TURNS);
  const transcript = transcriptOf(input.previous?.text ?? null, rebuild(earlier));
  if (!(await input.budget.reserve(estimateTokens(transcript))))
    return { ok: false, reason: 'resting' };
  let written: Awaited<ReturnType<typeof writeSummary>>;
  try {
    written = await writeSummary(input.client, transcript, input.focus);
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
  const fields = { text: written.text, keeps: kept.map((turn) => turn.signature) };
  const summary = { ...fields, signature: summarySignature(input.key, fields) };
  const used = requestTokens(corpus, input.tools, [
    ...summaryMessages(summary),
    ...rebuild(afterSummary(summary, kept)),
  ]);
  return { ok: true, summary, used, condensed: earlier.length, generation: written.generation };
}
