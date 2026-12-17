import type Anthropic from '@anthropic-ai/sdk';
import { z } from 'zod';
import type { ClientTools } from './clientTools.js';
import { TOOL_NAMES } from './tools.js';

type ContentBlockParam = Anthropic.Beta.BetaContentBlockParam;

const MAX_BLOCK_CHARS = 200_000;

/** One block of an assistant message as a signed turn stores it. */
const storedBlock = z.discriminatedUnion('type', [
  z.object({ type: z.literal('text'), text: z.string().max(MAX_BLOCK_CHARS) }),
  z.object({
    type: z.literal('thinking'),
    thinking: z.string().max(MAX_BLOCK_CHARS),
    signature: z.string().max(MAX_BLOCK_CHARS),
  }),
  z.object({ type: z.literal('redacted_thinking'), data: z.string().max(MAX_BLOCK_CHARS) }),
  z.object({
    type: z.literal('fallback'),
    from: z.object({ model: z.string().max(200) }),
    to: z.object({ model: z.string().max(200) }),
    trigger: z.unknown().optional(),
  }),
  z.object({
    type: z.literal('tool_use'),
    id: z.string().max(200),
    name: z.string().max(64),
    input: z.record(z.string(), z.unknown()),
  }),
]);
export type StoredBlock = z.infer<typeof storedBlock>;

export function toParam(block: StoredBlock): ContentBlockParam {
  switch (block.type) {
    case 'text':
      return { type: 'text', text: block.text };
    case 'thinking':
      return { type: 'thinking', thinking: block.thinking, signature: block.signature };
    case 'redacted_thinking':
      return { type: 'redacted_thinking', data: block.data };
    case 'fallback':
      return {
        type: 'fallback',
        from: { model: block.from.model },
        to: { model: block.to.model },
        ...(block.trigger === undefined ? {} : { trigger: block.trigger }),
      };
    case 'tool_use':
      return { type: 'tool_use', id: block.id, name: block.name, input: block.input };
  }
}

const knownTool = (name: string, clientTools: ClientTools): boolean =>
  (TOOL_NAMES as readonly string[]).includes(name) || clientTools.has(name);

// The live loop sends back no thinking or tool call from before a message's
// last fallback block (echoContent in agent.ts), so a rebuild drops them too.
function afterFallback(blocks: StoredBlock[]): StoredBlock[] {
  const boundary = blocks.map((block) => block.type).lastIndexOf('fallback');
  if (boundary < 0) return blocks;
  return blocks.filter(
    (block, i) =>
      i >= boundary ||
      !(
        block.type === 'thinking' ||
        block.type === 'redacted_thinking' ||
        block.type === 'tool_use'
      )
  );
}

// A finished turn with a fallback goes back as its answer text alone, as it
// always has. A pending turn is the same turn going on, so it keeps the
// fallback block, as the live loop does within one request. So does a closed
// turn, which is a pending turn that the reader passed.
export function storedMessages(
  messages: readonly unknown[],
  clientTools: ClientTools,
  keepFallback: boolean
): StoredBlock[][] | null {
  const parsed: StoredBlock[][] = [];
  for (const content of messages) {
    if (!Array.isArray(content)) return null;
    const blocks: StoredBlock[] = [];
    for (const block of content) {
      const result = storedBlock.safeParse(block);
      if (!result.success) return null;
      if (result.data.type === 'tool_use' && !knownTool(result.data.name, clientTools)) return null;
      if (result.data.type === 'fallback' && !keepFallback) return null;
      blocks.push(result.data);
    }
    parsed.push(afterFallback(blocks));
  }
  return parsed;
}

/** The text of the last message after its last tool call, as the panel shows it. */
export function answerOnly(messages: readonly unknown[]): StoredBlock[][] {
  const last = messages.at(-1);
  const blocks: unknown[] = Array.isArray(last) ? last : [];
  const calls = blocks.map((block) => storedBlock.safeParse(block).data?.type);
  const text = blocks
    .slice(calls.lastIndexOf('tool_use') + 1)
    .flatMap((block) => {
      const result = storedBlock.safeParse(block);
      return result.success && result.data.type === 'text' ? [result.data.text] : [];
    })
    .join('')
    .trim();
  return text ? [[{ type: 'text', text }]] : [];
}
