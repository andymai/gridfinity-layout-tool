import type Anthropic from '@anthropic-ai/sdk';
import { CLIENT_TOOLS } from './clientTools.js';
import {
  TURN_VERSION,
  chainHead,
  checkChain,
  rebuildMessages,
  summaryMessages,
} from './history.js';
import type { ChatSummary, StoredTurn } from './history.js';
import { appOrigin } from './origin.js';
import { requestTokens } from './size.js';
import { docsSource } from './source.js';
import type { DocsSource } from './source.js';
import { createToolRunner, toolDefinitions } from './tools.js';
import type { Door, ToolRunner } from './tools.js';

type MessageParam = Anthropic.Beta.BetaMessageParam;

export async function toolRunner(
  turns: readonly StoredTurn[],
  locale: string
): Promise<{ source: DocsSource; run: ToolRunner }> {
  const source = await docsSource();
  const locales = new Set([
    source.locale(locale),
    ...turns.map((turn) => source.locale(turn.locale)),
  ]);
  const tables = new Map(
    await Promise.all([...locales].map(async (code) => [code, await source.labels(code)] as const))
  );
  const run = createToolRunner(
    source.corpus,
    (code) => tables.get(code) ?? source.english,
    source.english,
    appOrigin()
  );
  return { source, run };
}

export interface ChatInput {
  readonly turns: readonly StoredTurn[];
  readonly summary: ChatSummary | undefined;
  readonly locale: string;
  readonly door: Door;
  readonly sessionId: string;
  /** The door's turn key; null without `TOKEN_SALT`, when no chat can verify. */
  readonly key: string | null;
  /** List propose_changes. */
  readonly changes: boolean;
}

export type PreparedChat =
  | { readonly ok: false }
  | {
      readonly ok: true;
      readonly source: DocsSource;
      readonly run: ToolRunner;
      readonly tools: Anthropic.Beta.BetaToolUnion[];
      readonly history: MessageParam[];
      /**
       * The chat's size: the count of its rebuilt history, or the signed count
       * of its newest round when that is larger. A signed count is only a
       * lower bound.
       */
      readonly tokens: number;
      /** The signature that the next turn chains from. */
      readonly head: string;
      /** The summary and turns that the request sent and the server did not use. */
      readonly dropped: number;
    };

/**
 * The chat that a request carries, checked, rebuilt and measured. A chain
 * that does not verify, such as one from another door or one signed under
 * another salt, is not used at all: the question then starts a new chain.
 * A repeated signature is never benign, so the request fails.
 */
export async function prepareChat(input: ChatInput): Promise<PreparedChat> {
  const { key, door, sessionId } = input;
  const sent = input.turns.length + (input.summary ? 1 : 0);
  const check =
    sent === 0
      ? 'ok'
      : key === null
        ? 'broken'
        : checkChain(key, sessionId, input.summary, input.turns);
  if (check === 'repeated') return { ok: false };
  const summary = check === 'ok' ? input.summary : undefined;
  const turns = check === 'ok' ? input.turns : [];
  const { source, run } = await toolRunner(turns, input.locale);
  const history = [
    ...summaryMessages(summary),
    ...rebuildMessages(source.corpus, turns, run, source.locale, () => true, CLIENT_TOOLS, door),
  ];
  const tools = toolDefinitions(source.corpus, input.changes);
  // A turn from before the chain signed no count; its size comes from its bytes.
  const newest = turns.at(-1);
  const signed = (newest?.v === TURN_VERSION ? newest.tokens : undefined) ?? summary?.tokens ?? 0;
  return {
    ok: true,
    source,
    run,
    tools,
    history,
    tokens: Math.max(signed, requestTokens(source.corpus, tools, history, door)),
    head: chainHead(sessionId, summary, turns),
    dropped: check === 'ok' ? 0 : sent,
  };
}
