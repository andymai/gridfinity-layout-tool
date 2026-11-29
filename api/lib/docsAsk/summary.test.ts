import Anthropic from '@anthropic-ai/sdk';
import { describe, expect, it, vi } from 'vitest';
import { estimateTokens } from './size.js';
import { costUsd } from './spend.js';
import { SUMMARY_PROMPT, transcriptOf, writeSummary } from './summary.js';

describe('transcriptOf', () => {
  it('writes the questions, the tool calls with their results, and the answers, without thinking', () => {
    const transcript = transcriptOf('The reader prints on a 180 x 180 mm bed.', [
      { role: 'user', content: 'Which grid fits 412 x 318 mm?' },
      { role: 'system', content: 'Reader context: the app.' },
      {
        role: 'assistant',
        content: [
          { type: 'thinking', thinking: 'secret plan', signature: 's' },
          { type: 'tool_use', id: 't1', name: 'drawer_fit', input: { widthMm: 412 } },
        ],
      },
      {
        role: 'user',
        content: [{ type: 'tool_result', tool_use_id: 't1', content: 'Grid 9 x 7.' }],
      },
      { role: 'assistant', content: [{ type: 'text', text: 'Use the 9 x 7 grid.' }] },
    ]);
    expect(transcript.split('\n\n')).toEqual([
      'Summary of the chat before this part:\nThe reader prints on a 180 x 180 mm bed.',
      'Reader: Which grid fits 412 x 318 mm?',
      'Ask AI called drawer_fit with {"widthMm":412}',
      'Result: Grid 9 x 7.',
      'Ask AI: Use the 9 x 7 grid.',
    ]);
    expect(transcript).not.toContain('secret plan');
    expect(transcript).not.toContain('Reader context');
  });
});

describe('writeSummary', () => {
  // A stream that counts its input first, as the API does, and can fail at any point.
  type FailAt = 'start' | 'middle' | 'final';
  function client(
    message: Partial<Anthropic.Beta.BetaMessage>,
    fail?: Error,
    at: FailAt = 'middle'
  ) {
    const final = {
      model: 'claude-opus-5-5',
      stop_reason: 'end_turn',
      usage: { input_tokens: 1000, output_tokens: 200 },
      content: [{ type: 'text', text: '  Drawer 412 x 318 mm.  ' }],
      ...message,
    };
    const stream = vi.fn((_params: unknown, _options?: { signal?: AbortSignal }) => ({
      async *[Symbol.asyncIterator]() {
        if (fail && at === 'start') throw fail;
        yield {
          type: 'message_start',
          message: { model: final.model, usage: { ...final.usage, output_tokens: 1 } },
        };
        if (fail && at === 'middle') throw fail;
        yield { type: 'message_delta', usage: { output_tokens: final.usage.output_tokens } };
      },
      finalMessage: () => (fail && at === 'final' ? Promise.reject(fail) : Promise.resolve(final)),
    }));
    return { stream, client: { beta: { messages: { stream } } } as unknown as Anthropic };
  }

  it('asks Opus 5.5 with the summary prompt and the focus, and prices the call', async () => {
    const { stream, client: fake } = client({});
    const written = await writeSummary(fake, 'Reader: Hi?', 'the drawer');
    expect(written.text).toBe('Drawer 412 x 318 mm.');
    expect(written.costUsd).toBeCloseTo((1000 * 4 + 200 * 20) / 1_000_000);
    expect(written.generation).toMatchObject({ inputTokens: 1000, outputTokens: 200, text: '' });
    expect(stream.mock.calls[0]?.[0]).toEqual(
      expect.objectContaining({
        model: 'claude-opus-5-5',
        system: SUMMARY_PROMPT,
        messages: [
          {
            role: 'user',
            content:
              'Reader: Hi?\n\nThe reader asked the summary to keep this in focus: "the drawer"',
          },
        ],
      })
    );
  });

  // The input the call reads and every output token it may write, at the model's price.
  const estimate = costUsd('claude-opus-5-5', {
    input_tokens: estimateTokens([SUMMARY_PROMPT, 'Reader: Hi?']),
    output_tokens: 8000,
  });
  const failure = async (at: FailAt, fail = new Error('Request was aborted.')) => {
    const fake = client({}, fail, at);
    const abort = new AbortController();
    const error = (await writeSummary(fake.client, 'Reader: Hi?', undefined, abort.signal).catch(
      (caught: unknown) => caught
    )) as { costUsd?: number };
    expect(fake.stream.mock.calls[0]?.[1]).toEqual({ signal: abort.signal });
    return error.costUsd;
  };

  it('charges the estimate for a call that stops before its stream starts', async () => {
    expect(await failure('start')).toBeGreaterThanOrEqual(estimate);
  });

  it('charges at least the estimate for a call that stops in the middle of its stream', async () => {
    expect(await failure('middle')).toBeGreaterThanOrEqual(estimate);
  });

  it('charges at least the estimate for a stream that ends with no final usage', async () => {
    expect(
      await failure('final', new Error('stream ended without message_stop'))
    ).toBeGreaterThanOrEqual(estimate);
  });

  it('charges nothing for a call that the API refused before it started', async () => {
    const refused = new Anthropic.APIError(
      529,
      { type: 'overloaded_error' },
      'Overloaded',
      new Headers()
    );
    expect(await failure('start', refused)).toBeUndefined();
  });

  it('fails on a summary cut at max_tokens, or one past the cap, with the cost of the call', async () => {
    const cut = client({ stop_reason: 'max_tokens' });
    await expect(writeSummary(cut.client, 'Reader: Hi?')).rejects.toMatchObject({
      costUsd: expect.any(Number),
    });
    const long = client({ content: [{ type: 'text', text: 'x'.repeat(40_001) }] as never });
    await expect(writeSummary(long.client, 'Reader: Hi?')).rejects.toThrow('No summary');
  });

  it('fails on a refusal or an empty summary, with the cost of the call', async () => {
    const refused = client({ stop_reason: 'refusal', content: [] });
    await expect(writeSummary(refused.client, 'Reader: Hi?')).rejects.toMatchObject({
      costUsd: expect.any(Number),
    });
    const empty = client({ content: [{ type: 'text', text: ' ' }] as never });
    await expect(writeSummary(empty.client, 'Reader: Hi?')).rejects.toThrow('No summary');
  });
});
