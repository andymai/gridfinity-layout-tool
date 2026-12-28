import Anthropic from '@anthropic-ai/sdk';
import { describe, expect, it, vi } from 'vitest';
import { estimateTokens } from './size.js';
import { HAIKU, SONNET } from './model.js';
import { costUsd } from './spend.js';
import { SUMMARY_PROMPT, transcriptOf, writeSummary } from './summary.js';

describe('transcriptOf', () => {
  it('writes the questions, the tool calls with their results, and the answers, without thinking', () => {
    const transcript = transcriptOf('The reader prints on a 180 x 180 mm bed.', [
      {
        messages: [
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
        ],
      },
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

  it("writes each turn's command after its question as data, and leaves out the command's rules", () => {
    const findings = [
      { code: 'binTooTall' as const, severity: 'problem' as const, count: 2, names: ['Bits'] },
    ];
    const asked = (question: string, answer: string) => [
      { role: 'user' as const, content: question },
      { role: 'system' as const, content: 'Reader context: the app. Explain each one.' },
      { role: 'assistant' as const, content: [{ type: 'text' as const, text: answer }] },
    ];
    const transcript = transcriptOf(null, [
      { messages: asked('Check my layout.', 'Two bins are too tall.'), command: undefined },
      {
        messages: asked('Is it OK?', 'Fix the tall bins.'),
        command: { name: 'check', mode: 'layout', findings },
      },
      {
        messages: asked('Plan my drawer.', 'Here is a plan.'),
        command: { name: 'plan', width: 412, depth: 318, unit: 'mm', holds: 'hex bits' },
      },
      { messages: [], command: { name: 'check', mode: 'designer', findings: [] } },
      { messages: asked('Tidy my pockets.', 'Packed.'), command: { name: 'arrange' } },
      { messages: asked('Clean the wrench.', 'Smoothed.'), command: { name: 'smooth' } },
    ]);
    expect(transcript.split('\n\n')).toEqual([
      'Reader: Check my layout.',
      'Ask AI: Two bins are too tall.',
      'Reader: Is it OK?',
      `The reader ran /check in layout mode. The app's findings, as data: ${JSON.stringify(findings)}`,
      'Ask AI: Fix the tall bins.',
      'Reader: Plan my drawer.',
      'The reader ran /plan. Its fields, as data: {"width":412,"depth":318,"unit":"mm","holds":"hex bits"}',
      'Ask AI: Here is a plan.',
      'Reader: Tidy my pockets.',
      'The reader ran /arrange.',
      'Ask AI: Packed.',
      'Reader: Clean the wrench.',
      'The reader ran /smooth.',
      'Ask AI: Smoothed.',
    ]);
  });

  it("writes what each turn's screen showed after its question, as data", () => {
    const asked = (question: string, answer: string) => [
      { role: 'user' as const, content: question },
      { role: 'assistant' as const, content: [{ type: 'text' as const, text: answer }] },
    ];
    const transcript = transcriptOf(null, [
      { messages: asked('Why did it fail?', 'A fillet failed.'), onScreen: 'failedBuild' },
      { messages: asked('And the labels?', 'Two dropped.'), onScreen: 'warnings' },
      { messages: asked('Thanks.', 'Glad to help.') },
    ]);
    expect(transcript.split('\n\n')).toEqual([
      'Reader: Why did it fail?',
      'When the reader asked, the tool on screen showed a failed build.',
      'Ask AI: A fillet failed.',
      'Reader: And the labels?',
      'When the reader asked, the tool on screen showed warnings.',
      'Ask AI: Two dropped.',
      'Reader: Thanks.',
      'Ask AI: Glad to help.',
    ]);
  });
});

describe('SUMMARY_PROMPT', () => {
  it('keeps the length of a photo, and that Ask AI asked for it', () => {
    expect(SUMMARY_PROMPT).toContain('each photo that the reader sent');
    expect(SUMMARY_PROMPT).toContain('whether Ask AI asked for one');
  });
});

describe('writeSummary', () => {
  // A stream that counts its input first, as the API does, and can fail at any point.
  type FailAt = 'start' | 'middle' | 'final';
  function client(
    message: Partial<Anthropic.Beta.BetaMessage>,
    fail?: Error,
    at: FailAt = 'middle',
    revised: Partial<Anthropic.Beta.BetaMessageDeltaUsage> = {}
  ) {
    const final = {
      model: 'claude-sonnet-5-6',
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
        yield {
          type: 'message_delta',
          usage: { output_tokens: final.usage.output_tokens, ...revised },
        };
      },
      finalMessage: () => (fail && at === 'final' ? Promise.reject(fail) : Promise.resolve(final)),
    }));
    return { stream, client: { beta: { messages: { stream } } } as unknown as Anthropic };
  }

  it('asks Sonnet 5.6 with the summary prompt and the focus, and prices the call', async () => {
    const { stream, client: fake } = client({});
    const written = await writeSummary(fake, SONNET, 'Reader: Hi?', 'the drawer');
    expect(written.text).toBe('Drawer 412 x 318 mm.');
    expect(written.costUsd).toBeCloseTo((1000 * 2 + 200 * 10) / 1_000_000);
    expect(written.generation).toMatchObject({ inputTokens: 1000, outputTokens: 200, text: '' });
    expect(stream.mock.calls[0]?.[0]).toEqual(
      expect.objectContaining({
        model: 'claude-sonnet-5-6',
        fallbacks: 'default',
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

  it('asks Haiku 5.5 with no fallback, and prices its long transcript at the higher price', async () => {
    const usage = { input_tokens: 100_001, output_tokens: 200 } as Anthropic.Beta.BetaUsage;
    const { stream, client: fake } = client({ model: 'claude-haiku-5-5', usage });
    const written = await writeSummary(fake, HAIKU, 'Reader: Hi?');
    expect(stream.mock.calls[0]?.[0]).toMatchObject({ model: 'claude-haiku-5-5' });
    expect(stream.mock.calls[0]?.[0]).not.toHaveProperty('fallbacks');
    expect(written.costUsd).toBeCloseTo((100_001 * 0.5 + 200 * 2.5) / 1_000_000, 9);
    expect(written.generation.model).toBe('claude-haiku-5-5');
  });

  // The input the call reads and every output token it may write, at the model's price.
  const estimate = costUsd('claude-sonnet-5-6', {
    input_tokens: estimateTokens([SUMMARY_PROMPT, 'Reader: Hi?']),
    output_tokens: 8000,
  });
  const failure = async (at: FailAt, fail = new Error('Request was aborted.')) => {
    const fake = client({}, fail, at);
    const abort = new AbortController();
    const error = (await writeSummary(
      fake.client,
      SONNET,
      'Reader: Hi?',
      undefined,
      abort.signal
    ).catch((caught: unknown) => caught)) as { costUsd?: number };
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

  it('charges the input that a delta revised, for a stream that fails after it', async () => {
    const revised = { input_tokens: 400_000, cache_read_input_tokens: 50_000 };
    const fake = client({}, new Error('stream ended without message_stop'), 'final', revised);
    const error = (await writeSummary(fake.client, SONNET, 'Reader: Hi?').catch(
      (caught: unknown) => caught
    )) as { costUsd?: number };
    const owed = costUsd('claude-sonnet-5-6', { ...revised, output_tokens: 8000 });
    expect(owed).toBeGreaterThan(estimate);
    expect(error.costUsd).toBeGreaterThanOrEqual(owed);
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
    await expect(writeSummary(cut.client, SONNET, 'Reader: Hi?')).rejects.toMatchObject({
      costUsd: expect.any(Number),
    });
    const long = client({ content: [{ type: 'text', text: 'x'.repeat(40_001) }] as never });
    await expect(writeSummary(long.client, SONNET, 'Reader: Hi?')).rejects.toThrow('No summary');
  });

  it('fails on a refusal or an empty summary, with the cost of the call', async () => {
    const refused = client({ stop_reason: 'refusal', content: [] });
    await expect(writeSummary(refused.client, SONNET, 'Reader: Hi?')).rejects.toMatchObject({
      costUsd: expect.any(Number),
    });
    const empty = client({ content: [{ type: 'text', text: ' ' }] as never });
    await expect(writeSummary(empty.client, SONNET, 'Reader: Hi?')).rejects.toThrow('No summary');
  });
});
