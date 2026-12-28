import { describe, expect, it } from 'vitest';
import { jpegFile } from '../../../src/shared/photo/testing/photoFixtures.js';
import type { AskCorpus } from './corpus.js';
import { MAX_PHOTO_TOKENS, photoTokens } from './photo.js';
import { SYSTEM_PROMPT, stablePrompt } from './prompt.js';
import {
  MAX_BODY_BYTES,
  SIZE_BUDGET_TOKENS,
  chatSize,
  estimateTokens,
  messageTokens,
  requestTokens,
  roundTokens,
} from './size.js';

const corpus: AskCorpus = { version: 'test', map: 'map', pages: {} };

describe('the chat size', () => {
  it('estimates three bytes of JSON as one token, rounded up', () => {
    expect(estimateTokens('ab')).toBe(2);
    expect(estimateTokens({ a: 'é' })).toBe(Math.ceil(Buffer.byteLength('{"a":"é"}') / 3));
  });

  it('estimates a request from the system prompt, the page map, the tools and the messages', () => {
    const bare = requestTokens(corpus, 'docs', [], []);
    expect(bare).toBeGreaterThan(SYSTEM_PROMPT.length / 3);
    const messages = [{ role: 'user' as const, content: 'x'.repeat(3000) }];
    expect(requestTokens(corpus, 'docs', [], messages)).toBeGreaterThan(bare + 999);
  });

  it('counts the fixed rules of the app', () => {
    const rules = estimateTokens(stablePrompt(corpus, 'app').slice(2));
    const more = requestTokens(corpus, 'app', [], []) - requestTokens(corpus, 'docs', [], []);
    expect(rules).toBeGreaterThan(5000);
    expect(Math.abs(more - rules)).toBeLessThan(3);
  });

  it('leaves out the signatures of thinking blocks, which are opaque data and not text', () => {
    const thinking = (signature: string) => [
      {
        role: 'assistant' as const,
        content: [
          { type: 'thinking' as const, thinking: 'Check the drawer.', signature },
          { type: 'text' as const, text: 'It fits.' },
        ],
      },
    ];
    expect(requestTokens(corpus, 'docs', [], thinking('s'.repeat(90_000)))).toBe(
      requestTokens(corpus, 'docs', [], thinking(''))
    );
    expect(messageTokens(thinking('s'.repeat(90_000)))).toBe(messageTokens(thinking('')));
  });

  it('counts a photo by its pixels, not by its bytes, and an unreadable one at the most a photo costs', () => {
    const asking = (data: string) => [
      {
        role: 'user' as const,
        content: [
          {
            type: 'image' as const,
            source: { type: 'base64' as const, media_type: 'image/jpeg' as const, data },
          },
          { type: 'text' as const, text: 'What is this?' },
        ],
      },
    ];
    const header = Buffer.from(jpegFile(1568, 1176)).toString('base64');
    const tokens = photoTokens({ width: 1568, height: 1176 });
    // The bytes past the header do not count: the start of the file holds the size.
    const padded = asking(header + 'A'.repeat(1_000_000));
    expect(messageTokens(padded)).toBe(messageTokens(asking(header)));
    expect(messageTokens(padded)).toBeGreaterThan(tokens);
    expect(messageTokens(padded)).toBeLessThan(tokens + 100);
    expect(requestTokens(corpus, 'docs', [], padded)).toBe(
      requestTokens(corpus, 'docs', [], asking(header))
    );
    expect(messageTokens(asking('A'.repeat(100))) - messageTokens(asking(header))).toBe(
      MAX_PHOTO_TOKENS - tokens
    );
  });

  it('counts all that the last round read and wrote, which the next request sends again', () => {
    const generation = {
      spanId: 's',
      model: 'claude-opus-5-5',
      inputTokens: 300,
      outputTokens: 900,
      cacheReadTokens: 40_000,
      cacheWriteTokens: 2_000,
      costUsd: 0,
      latencySeconds: 1,
      firstTokenSeconds: null,
      stopReason: 'end_turn',
      text: '',
      toolCalls: [],
    };
    expect(roundTokens(generation)).toBe(43_200);
    expect(roundTokens(undefined)).toBeUndefined();
  });

  it('holds 15% of the context window, with the 512 KiB body cap as a second limit', () => {
    expect(SIZE_BUDGET_TOKENS).toBe(150_000);
    expect(MAX_BODY_BYTES).toBe(512 * 1024);
    expect(chatSize(50_000)).toEqual({ used: 50_000, budget: 150_000, bodyLimit: 512 * 1024 });
  });
});
