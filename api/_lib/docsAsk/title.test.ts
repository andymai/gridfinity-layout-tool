import Anthropic from '@anthropic-ai/sdk';
import { describe, expect, it, vi } from 'vitest';
import { estimateTokens } from './size.js';
import { ROUND_RESERVE_USD } from './spend.js';
import {
  MAX_TITLE_CHARS,
  TITLE_PROMPT,
  cleanTitle,
  titleCeilingUsd,
  titleInput,
  writeTitle,
} from './title.js';

const turn = {
  question: 'How deep should a bin for pens be?',
  messages: [
    [
      { type: 'text', text: 'I will read the docs first.' },
      { type: 'tool_use', id: 't1', name: 'read_docs_page', input: { path: '/bins/height' } },
    ],
    [
      { type: 'thinking', thinking: 'secret plan', signature: 's' },
      { type: 'text', text: 'Use 6 height units. ' },
      { type: 'text', text: 'A pen is about 140 mm long.' },
    ],
  ],
};

describe('titleInput', () => {
  it('holds the question and the text of the last message only', () => {
    expect(titleInput(turn)).toBe(
      '<question>\nHow deep should a bin for pens be?\n</question>\n\n' +
        '<answer_start>\nUse 6 height units. A pen is about 140 mm long.\n</answer_start>'
    );
  });

  it('names the command that the turn asked with', () => {
    const asked = { ...turn, command: { name: 'arrange' as const } };
    expect(titleInput(asked)).toContain('The maker asked it with the /arrange command.');
  });

  it('gives the question alone for a turn that ends with no text', () => {
    const silent = { question: 'Add three pen bins.', messages: [[{ type: 'tool_use' }]] };
    expect(titleInput(silent)).toBe('<question>\nAdd three pen bins.\n</question>');
    expect(titleInput({ question: 'Hi?', messages: [] })).toBe('<question>\nHi?\n</question>');
  });

  it('cuts a long question and a long answer, and leaves no half of a character', () => {
    const long = {
      question: `${'q'.repeat(999)}😀 and more`,
      messages: [[{ type: 'text', text: 'a'.repeat(5000) }]],
    };
    const input = titleInput(long);
    expect(input).toContain(`<question>\n${'q'.repeat(999)}\n</question>`);
    expect(input).toContain(`<answer_start>\n${'a'.repeat(1500)}\n</answer_start>`);
  });
});

describe('cleanTitle', () => {
  it('makes one plain line', () => {
    expect(cleanTitle('  Pen bin\n depth\t ')).toBe('Pen bin depth');
    expect(cleanTitle('Pen\u202E bin\u0007 depth')).toBe('Pen bin depth');
  });

  it('takes away the quotes around a title, and the period after it', () => {
    expect(cleanTitle('"Pen bin depth."')).toBe('Pen bin depth');
    expect(cleanTitle('«Profondeur du bac»')).toBe('Profondeur du bac');
    expect(cleanTitle('ペン用ビンの深さ。')).toBe('ペン用ビンの深さ');
  });

  it('keeps the quotes of two quoted parts, and an ellipsis', () => {
    expect(cleanTitle('"Snug" or "loose" fit')).toBe('"Snug" or "loose" fit');
    expect(cleanTitle('"Snug" or "loose"')).toBe('"Snug" or "loose"');
    expect(cleanTitle('Bins for screws...')).toBe('Bins for screws...');
  });

  it('refuses an answer that is not a title', () => {
    expect(cleanTitle(' \n ')).toBeNull();
    expect(cleanTitle('""')).toBeNull();
    expect(cleanTitle('x'.repeat(MAX_TITLE_CHARS))).toBe('x'.repeat(MAX_TITLE_CHARS));
    expect(cleanTitle('x'.repeat(MAX_TITLE_CHARS + 1))).toBeNull();
  });
});

describe('writeTitle', () => {
  function client(message: Partial<Anthropic.Message> | Error) {
    const final = {
      model: 'claude-haiku-5-5',
      stop_reason: 'end_turn',
      usage: { input_tokens: 400, output_tokens: 30 },
      content: [{ type: 'text', text: ' "Pen bin depth." ' }],
      ...(message instanceof Error ? {} : message),
    };
    const create = vi.fn((_params: unknown, _options?: unknown) =>
      message instanceof Error ? Promise.reject(message) : Promise.resolve(final)
    );
    return { create, client: { messages: { create } } as unknown as Anthropic };
  }

  function budget(reserved = true) {
    return {
      reserve: vi.fn((_inputTokens?: number) => Promise.resolve(reserved)),
      charge: vi.fn((_usd: number) => Promise.resolve()),
      release: vi.fn(() => Promise.resolve()),
    };
  }

  const inputTokens = estimateTokens([TITLE_PROMPT, titleInput(turn)]);

  it('asks Haiku 5.5 one time, at low effort, and charges what the call used', async () => {
    const { create, client: fake } = client({});
    const spend = budget();
    expect(await writeTitle([{ client: fake, budget: spend }], turn)).toEqual({
      ok: true,
      title: 'Pen bin depth',
    });
    expect(create).toHaveBeenCalledTimes(1);
    expect(create.mock.calls[0]?.[0]).toEqual({
      model: 'claude-haiku-5-5',
      max_tokens: 1024,
      output_config: { effort: 'low' },
      system: TITLE_PROMPT,
      messages: [{ role: 'user', content: titleInput(turn) }],
    });
    expect(create.mock.calls[0]?.[1]).toEqual({ timeout: 20_000, maxRetries: 0 });
    expect(spend.reserve).toHaveBeenCalledWith(inputTokens);
    expect(spend.charge).toHaveBeenCalledTimes(1);
    expect(spend.charge.mock.calls[0]?.[0]).toBeCloseTo((400 * 0.1 + 30 * 0.5) / 1_000_000);
    expect(spend.release).toHaveBeenCalledTimes(1);
  });

  it('reads the title after the thinking of the model', async () => {
    const { client: fake } = client({
      content: [
        { type: 'thinking', thinking: '', signature: 's' },
        { type: 'text', text: 'Pen bin depth' },
      ] as never,
    });
    expect(await writeTitle([{ client: fake, budget: budget() }], turn)).toEqual({
      ok: true,
      title: 'Pen bin depth',
    });
  });

  it.each([
    ['a refusal', { stop_reason: 'refusal', content: [] }],
    ['an answer cut at max_tokens', { stop_reason: 'max_tokens' }],
    ['an answer too long for a title', { content: [{ type: 'text', text: 'x'.repeat(61) }] }],
  ] as const)('gives no title for %s, and charges the call', async (_name, message) => {
    const { client: fake } = client(message as never);
    const spend = budget();
    expect(await writeTitle([{ client: fake, budget: spend }], turn)).toEqual({
      ok: false,
      reason: 'failed',
    });
    expect(spend.charge).toHaveBeenCalledTimes(1);
    expect(spend.release).toHaveBeenCalledTimes(1);
  });

  it('makes no call when the cap refuses the reserve', async () => {
    const { create, client: fake } = client({});
    const spend = budget(false);
    expect(await writeTitle([{ client: fake, budget: spend }], turn)).toEqual({
      ok: false,
      reason: 'resting',
    });
    expect(create).not.toHaveBeenCalled();
    expect(spend.charge).not.toHaveBeenCalled();
  });

  it('charges nothing for a call that the API refused before it started', async () => {
    const refused = new Anthropic.APIError(
      529,
      { type: 'overloaded_error' },
      'Overloaded',
      new Headers()
    );
    const spend = budget();
    expect(await writeTitle([{ client: client(refused).client, budget: spend }], turn)).toEqual({
      ok: false,
      reason: 'failed',
    });
    expect(spend.charge).not.toHaveBeenCalled();
    expect(spend.release).toHaveBeenCalledTimes(1);
  });

  it('charges the ceiling for a call that ended with no answer', async () => {
    const lost = new Anthropic.APIConnectionTimeoutError();
    const spend = budget();
    expect(await writeTitle([{ client: client(lost).client, budget: spend }], turn)).toEqual({
      ok: false,
      reason: 'failed',
    });
    expect(spend.charge).toHaveBeenCalledWith(titleCeilingUsd(inputTokens));
    expect(spend.release).toHaveBeenCalledTimes(1);
  });

  it('charges each account for its own call when the spare one is lost', async () => {
    const lost = new Anthropic.APIConnectionTimeoutError();
    const spare = { client: client(lost).client, budget: budget(), failed: vi.fn(async () => {}) };
    const own = { client: client({}).client, budget: budget() };
    expect(await writeTitle([spare, own], turn)).toEqual({ ok: true, title: 'Pen bin depth' });
    expect(spare.budget.charge).toHaveBeenCalledExactlyOnceWith(titleCeilingUsd(inputTokens));
    expect(own.budget.charge).toHaveBeenCalledTimes(1);
  });
});

describe('titleCeilingUsd', () => {
  it('is the input and the whole output cap at the price of Haiku 5.5', () => {
    expect(titleCeilingUsd(2000)).toBeCloseTo((2000 * 0.1 + 1024 * 0.5) / 1_000_000);
  });

  it('holds far less than a round of the answer model', () => {
    expect(titleCeilingUsd(2000)).toBeLessThan(ROUND_RESERVE_USD / 100);
  });
});
