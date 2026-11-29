import type Anthropic from '@anthropic-ai/sdk';
import type { AskCorpus } from './corpus.js';
import { SYSTEM_PROMPT } from './prompt.js';
import type { Generation } from './traces.js';

type MessageParam = Anthropic.Beta.BetaMessageParam;
type ToolUnion = Anthropic.Beta.BetaToolUnion;

/**
 * The input tokens that a request may hold. It is 15% of the model's 1M
 * context window: a cold round stays well inside the daily cap and the
 * function's time limit. Compaction in place starts at 90%.
 */
export const SIZE_BUDGET_TOKENS = 150_000;

/** The second limit: the request body, which holds every signed turn. */
export const MAX_BODY_BYTES = 512 * 1024;

/**
 * The compact op's body cap. One reply can add a large turn after the last
 * check, so it takes more than an ask, under Vercel's 4.5 MB request limit.
 */
export const MAX_COMPACT_BODY_BYTES = 4 * MAX_BODY_BYTES;

// English text runs about four bytes of JSON to a token; three keeps the
// estimate high for other scripts and for signatures.
const BYTES_PER_TOKEN = 3;

export interface ChatSize {
  /** Tokens: the last round's real count, or an estimate where none is known. */
  readonly used: number;
  readonly budget: number;
  /** The body cap in bytes, for the panel to weigh the turns that it sends. */
  readonly bodyLimit: number;
}

export function estimateTokens(value: unknown): number {
  return Math.ceil(Buffer.byteLength(JSON.stringify(value)) / BYTES_PER_TOKEN);
}

// A thinking block's signature is opaque data, not text that the model reads,
// and it is often far larger than the thinking it signs: counted by its
// bytes, it would refuse small chats.
function withoutSignatures(messages: readonly MessageParam[]): unknown[] {
  return messages.map((message) =>
    Array.isArray(message.content)
      ? {
          ...message,
          content: message.content.map((block) =>
            block.type === 'thinking' ? { ...block, signature: '' } : block
          ),
        }
      : message
  );
}

/** The estimate for messages alone. */
export function messageTokens(messages: readonly MessageParam[]): number {
  return estimateTokens(withoutSignatures(messages));
}

/** The estimate for a request, which the spend reserve also takes. */
export function requestTokens(
  corpus: AskCorpus,
  tools: readonly ToolUnion[],
  messages: readonly MessageParam[]
): number {
  return estimateTokens({
    system: [SYSTEM_PROMPT, corpus.map],
    tools,
    messages: withoutSignatures(messages),
  });
}

/**
 * Everything that the last round read and wrote: its input, cache reads and
 * writes, and its output, which the next request sends back.
 */
export function roundTokens(generation: Generation | undefined): number | undefined {
  if (generation === undefined) return undefined;
  return (
    generation.inputTokens +
    generation.cacheReadTokens +
    generation.cacheWriteTokens +
    generation.outputTokens
  );
}

export function chatSize(used: number): ChatSize {
  return { used, budget: SIZE_BUDGET_TOKENS, bodyLimit: MAX_BODY_BYTES };
}
