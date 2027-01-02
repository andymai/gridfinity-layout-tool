import type Anthropic from '@anthropic-ai/sdk';
import { clientToolsFor } from './clientTools.js';
import {
  TURN_VERSION,
  chainHead,
  checkChain,
  rebuildMessages,
  summaryMessages,
} from './history.js';
import type { AskFacts } from '../agent/index.js';
import type { ChatSummary, CheckedChain, StoredTurn } from './history.js';
import { changesOn } from './access.js';
import { turnKey } from './keys.js';
import { appOrigin } from './origin.js';
import { chatSize, requestTokens } from './size.js';
import { docsSource } from './source.js';
import type { DocsSource } from './source.js';
import { createToolRunner, toolDefinitions } from './tools.js';
import type { Door, ToolRunner } from './tools.js';

type MessageParam = Anthropic.Beta.BetaMessageParam;

export async function toolRunner(
  turns: readonly StoredTurn[],
  locale: string,
  door: Door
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
    appOrigin(),
    door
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

interface VerifiedChat {
  readonly summary: ChatSummary | undefined;
  readonly turns: readonly StoredTurn[];
}

export type PreparedChat =
  | { readonly ok: false }
  | {
      readonly ok: true;
      readonly source: DocsSource;
      readonly run: ToolRunner;
      readonly tools: Anthropic.Beta.BetaToolUnion[];
      readonly history: MessageParam[];
      /** The verified chat that `history` holds. */
      readonly verified: VerifiedChat;
      /** `history` keeps each docs read of an earlier turn as it ran. */
      readonly wholeDocs?: true;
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

export type ReadyChat = Extract<PreparedChat, { ok: true }>;

export function signedTokens(
  turns: readonly StoredTurn[],
  summary: ChatSummary | undefined
): number {
  // A turn from before the chain signed no count; its size comes from its bytes.
  const newest = turns.at(-1);
  return (newest?.v === TURN_VERSION ? newest.tokens : undefined) ?? summary?.tokens ?? 0;
}

function measured(
  chat: Pick<ReadyChat, 'source' | 'run' | 'tools' | 'verified'>,
  door: Door,
  wholeDocs: boolean
): Pick<ReadyChat, 'history' | 'tokens'> {
  const { source, verified } = chat;
  const history = [
    ...summaryMessages(verified.summary),
    ...rebuildMessages(
      source.corpus,
      verified.turns,
      chat.run,
      source.locale,
      () => true,
      clientToolsFor(door),
      door,
      wholeDocs
    ),
  ];
  return {
    history,
    tokens: Math.max(
      signedTokens(verified.turns, verified.summary),
      requestTokens(source.corpus, door, chat.tools, history)
    ),
  };
}

/**
 * The chat for Quick, with each docs read of an earlier turn as it ran. From an
 * outline alone, Quick takes back right answers, because it no longer sees
 * their source, and PAGE_NOTE does not stop it. Standard keeps the outline: it
 * holds to its answers, and the same text costs far more there.
 */
export function withWholeDocs(chat: ReadyChat, door: Door): ReadyChat {
  return { ...chat, ...measured(chat, door, true), wholeDocs: true as const };
}

// Under it, a prompt stays clear of Quick's price for long prompts, and the turn
// keeps a third of SIZE_BUDGET_TOKENS for its own reads.
export const WHOLE_DOCS_TOKENS = 100_000;

/** The chat that a new question on Quick reads: whole docs, when they fit beside its `asked` tokens. */
export function chatForQuick(chat: ReadyChat, door: Door, asked: number): ReadyChat {
  const whole = withWholeDocs(chat, door);
  return whole.tokens + asked > WHOLE_DOCS_TOKENS ? chat : whole;
}

/** What the panel sent: its summary and turns before the server verified them, and its facts for the trace. */
export interface PanelSent {
  readonly sent: number;
  readonly client?: AskFacts;
}

export const panelSent = (data: {
  readonly summary?: ChatSummary | undefined;
  readonly turns: readonly StoredTurn[];
  readonly client?: AskFacts | undefined;
}): PanelSent => ({
  sent: data.turns.length + (data.summary ? 1 : 0),
  ...(data.client ? { client: data.client } : {}),
});

/**
 * The chat that a request carries, checked, rebuilt and measured. A part that
 * does not verify, such as a turn from another door or one signed under
 * another salt, is dropped and counted, and the question then starts a new
 * chain. A repeated signature is never benign, so the request fails.
 */
export async function prepareChat(input: ChatInput): Promise<PreparedChat> {
  const { key, door, sessionId } = input;
  const sent = input.turns.length + (input.summary ? 1 : 0);
  const checked: CheckedChain =
    key === null
      ? { repeated: false, summary: undefined, turns: [], dropped: sent }
      : checkChain(key, sessionId, input.summary, input.turns);
  if (checked.repeated) return { ok: false };
  const { summary, turns, dropped } = checked;
  const { source, run } = await toolRunner(turns, input.locale, door);
  const tools = toolDefinitions(source.corpus, input.changes, door);
  const chat = { source, run, tools, verified: { summary, turns } };
  return {
    ok: true,
    ...chat,
    ...measured(chat, door, false),
    head: chainHead(sessionId, input.summary, input.turns, dropped),
    dropped,
  };
}

export function prepareFor(
  door: Door,
  sessionId: string,
  summary: ChatSummary | undefined,
  turns: readonly StoredTurn[],
  locale: string
): Promise<PreparedChat> {
  return prepareChat({
    turns,
    summary,
    locale,
    door,
    sessionId,
    key: turnKey(door),
    changes: changesOn(door),
  });
}

/** The chat's size after a turn, counted the way the next question's check counts it. */
export function sizeAfter(
  chat: ReadyChat,
  door: Door,
  stored: StoredTurn | null,
  tokens: number | undefined
) {
  if (stored === null) return chatSize(chat.tokens);
  const next = rebuildMessages(
    chat.source.corpus,
    [stored],
    chat.run,
    chat.source.locale,
    () => true,
    clientToolsFor(door),
    door,
    chat.wholeDocs
  );
  const counted = requestTokens(chat.source.corpus, door, chat.tools, [...chat.history, ...next]);
  return chatSize(Math.max(tokens ?? 0, counted));
}
