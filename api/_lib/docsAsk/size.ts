import type Anthropic from '@anthropic-ai/sdk';
import { PICTURES_PER_QUESTION, jpegSize } from '../agent/index.js';
import type { AskCorpus } from './corpus.js';
import { MAX_PHOTO_TOKENS, photoTokens } from './photo.js';
import { MAX_PICTURE_BASE64_CHARS } from './picture.js';
import { stablePrompt } from './prompt.js';
import type { Door } from './tools.js';
import type { Generation } from './traces.js';

type MessageParam = Anthropic.Beta.BetaMessageParam;
type ToolUnion = Anthropic.Beta.BetaToolUnion;

/**
 * The input tokens that a request may hold. It is 15% of the model's 1M
 * context window: a cold round stays well inside the daily cap and the
 * function's time limit. Compaction in place starts at 90%.
 */
export const SIZE_BUDGET_TOKENS = 150_000;

export const LAST_ROUND_EXTRA_TOKENS = 50_000;

/** The second limit: the request body, which holds every signed turn. */
export const MAX_BODY_BYTES = 512 * 1024;

/**
 * The compact op's body cap. One reply can add a large turn after the last
 * check, so it takes more than an ask, under Vercel's 4.5 MB request limit.
 */
export const MAX_COMPACT_BODY_BYTES = 4 * MAX_BODY_BYTES;

/** An app ask or resume with a photo: the photo, and turns under MAX_BODY_BYTES. */
export const MAX_PHOTO_BODY_BYTES = 3 * 1024 * 1024;

/** An app resume may also carry its turn's pictures beside its photo. */
const MAX_PICTURE_BYTES_SENT = PICTURES_PER_QUESTION * MAX_PICTURE_BASE64_CHARS;

/**
 * Whether a body is past its cap. An app ask or resume may carry one photo,
 * and the turns beside it keep the cap of every other request.
 */
export function overBodyCap(bytes: number, body: unknown, op: unknown): boolean {
  if (op === 'compact') return bytes > MAX_COMPACT_BODY_BYTES;
  const sent = body as
    | { door?: unknown; photo?: { data?: unknown }; pictures?: unknown }
    | null
    | undefined;
  if (sent?.door !== 'app') return bytes > MAX_BODY_BYTES;
  const photo = sent.photo?.data;
  const photoBytes = typeof photo === 'string' ? photo.length : 0;
  // Pictures add room only up to what two pictures can take.
  const pictures: readonly unknown[] = Array.isArray(sent.pictures) ? sent.pictures : [];
  let pictureBytes = 0;
  for (const picture of pictures) {
    const data = (picture as { data?: unknown } | null)?.data;
    if (typeof data === 'string') pictureBytes += data.length;
  }
  pictureBytes = Math.min(MAX_PICTURE_BYTES_SENT, pictureBytes);
  return (
    bytes - pictureBytes > MAX_PHOTO_BODY_BYTES ||
    bytes - photoBytes - pictureBytes > MAX_BODY_BYTES
  );
}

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

// A frame header sits near the start of a JPEG; past this, a photo counts at its most.
const HEADER_CHARS = 64 * 1024;

function imageTokens(block: Anthropic.Beta.BetaImageBlockParam): number {
  if (block.source.type !== 'base64') return MAX_PHOTO_TOKENS;
  const size = jpegSize(Buffer.from(block.source.data.slice(0, HEADER_CHARS), 'base64'));
  return size === null ? MAX_PHOTO_TOKENS : photoTokens(size);
}

// A thinking block's signature is opaque data, not text that the model reads,
// and it is often far larger than the thinking it signs: counted by its
// bytes, it would refuse small chats. An image counts by its pixels instead.
function counted(messages: readonly MessageParam[]): { messages: unknown[]; images: number } {
  let images = 0;
  const out = messages.map((message) =>
    Array.isArray(message.content)
      ? {
          ...message,
          content: message.content.map((block) => {
            if (block.type === 'thinking') return { ...block, signature: '' };
            if (block.type === 'tool_result' && Array.isArray(block.content)) {
              return {
                ...block,
                content: block.content.map((inner) => {
                  if (inner.type !== 'image') return inner;
                  images += imageTokens(inner);
                  return { type: 'image' };
                }),
              };
            }
            if (block.type !== 'image') return block;
            images += imageTokens(block);
            return { type: 'image' };
          }),
        }
      : message
  );
  return { messages: out, images };
}

/** The estimate for messages alone. */
export function messageTokens(messages: readonly MessageParam[]): number {
  const { messages: text, images } = counted(messages);
  return estimateTokens(text) + images;
}

/** The estimate for a request, which the spend reserve also takes. */
export function requestTokens(
  corpus: AskCorpus,
  door: Door,
  tools: readonly ToolUnion[],
  messages: readonly MessageParam[]
): number {
  const { messages: text, images } = counted(messages);
  return estimateTokens({ system: stablePrompt(corpus, door), tools, messages: text }) + images;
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
