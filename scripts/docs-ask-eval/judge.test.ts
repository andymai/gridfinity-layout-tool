import type Anthropic from '@anthropic-ai/sdk';
import { describe, expect, it, vi } from 'vitest';
import type { AskCorpus } from '../../api/_lib/docsAsk/corpus.js';
import type { GoldenCase } from './golden';
import { JUDGE_INSTRUCTIONS, JUDGE_MODEL, judge } from './judge';

describe('JUDGE_INSTRUCTIONS', () => {
  it('accepts marked general printing practice without a source', () => {
    expect(JUDGE_INSTRUCTIONS).toMatch(/common 3D-printing practice/);
    expect(JUDGE_INSTRUCTIONS).toMatch(/marks that advice as general practice/);
    expect(JUDGE_INSTRUCTIONS).toMatch(/such advice needs no source/);
  });

  it('still requires a source for claims about the app', () => {
    expect(JUDGE_INSTRUCTIONS).toMatch(/A claim about the app itself still needs one/);
    expect(JUDGE_INSTRUCTIONS).toMatch(
      /general practice that is not marked as such is unsupported/
    );
  });
});

describe('judge', () => {
  const corpus: AskCorpus = { version: 'test', map: '', pages: {} };
  const golden: GoldenCase = {
    id: 'layers',
    group: 'lookup',
    page: '/layouts/layers',
    turns: ['How do layers work?'],
    sources: [],
    expect: 'Layers stack bins.',
  };
  const passed = { verdict: 'pass', sourcesAnswer: true, missing: [], wrong: [], note: 'Right.' };
  function replying(stop: string, text: string) {
    const create = vi.fn((_params: Anthropic.MessageCreateParamsNonStreaming) =>
      Promise.resolve({
        model: JUDGE_MODEL,
        stop_reason: stop,
        usage: { input_tokens: 1000, output_tokens: 200 },
        content: [
          { type: 'thinking', thinking: '', signature: 'sig' },
          { type: 'text', text },
        ],
      })
    );
    return { create, client: { messages: { create } } as unknown as Anthropic };
  }
  const PRICE = (1000 * 4 + 200 * 20) / 1_000_000;
  const grade = (client: Anthropic) => judge(client, corpus, golden, [], [], []);

  it('grades on Opus 5.6 and prices the call', async () => {
    const { create, client } = replying('end_turn', JSON.stringify(passed));
    const graded = await grade(client);
    expect(graded).toEqual({ verdict: passed, error: null, costUsd: expect.closeTo(PRICE) });
    expect(create.mock.calls[0]?.[0]).toMatchObject({ model: 'claude-opus-5-6' });
  });

  // A reply that stopped early can hold JSON that parses, so the stop reason decides.
  it.each(['schema_enforcement_failed', 'max_tokens', 'refusal'])(
    'gives no verdict, but the cost, when the reply stops with %s',
    async (stop) => {
      const { client } = replying(stop, JSON.stringify(passed));
      expect(await grade(client)).toEqual({
        verdict: null,
        error: `Judge gave no verdict for layers: ${stop}`,
        costUsd: expect.closeTo(PRICE),
      });
    }
  );

  it.each(['{"verdict":"maybe"}', 'The answer passes.'])(
    'gives no verdict, but the cost, for the reply %s',
    async (text) => {
      const { client } = replying('end_turn', text);
      expect(await grade(client)).toEqual({
        verdict: null,
        error: 'Judge gave no verdict for layers: not a verdict',
        costUsd: expect.closeTo(PRICE),
      });
    }
  );
});
