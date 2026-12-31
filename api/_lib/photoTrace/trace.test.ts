import Anthropic from '@anthropic-ai/sdk';
import { describe, expect, it, vi } from 'vitest';
import type { SentPhoto } from '../docsAsk/photo.js';
import { TRACE_PROMPT } from './prompt.js';
import {
  TRACE_DEADLINE_MS,
  TRACE_MAX_TOKENS,
  traceCeilingUsd,
  traceInputTokens,
  tracePhoto,
} from './trace.js';

const photo: SentPhoto = { sha256: 'a'.repeat(64), width: 1568, height: 1176, data: 'QUJD' };
const TRACE = {
  tools: [
    {
      name: 'Scoop',
      outline: [
        [100, 100],
        [300, 100],
        [300, 300],
        [100, 300],
      ],
      holes: [],
    },
  ],
  scale: null,
};

function client(message: Partial<Anthropic.Message> | Error) {
  const final = {
    model: 'claude-sonnet-5-6',
    stop_reason: 'end_turn',
    usage: { input_tokens: 3000, output_tokens: 900 },
    content: [
      { type: 'thinking', thinking: 'a scoop', signature: 's' },
      { type: 'text', text: JSON.stringify(TRACE) },
    ],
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

const refused = (status: number): Error =>
  new Anthropic.APIError(status, { type: 'error' }, 'no', new Headers());

describe('tracePhoto', () => {
  it('asks Sonnet 5.6 one time with the photo, and charges what the call used', async () => {
    const { create, client: fake } = client({});
    const spend = budget();
    const traced = await tracePhoto([{ client: fake, budget: spend }], photo);
    expect(traced).toMatchObject({
      ok: true,
      trace: TRACE,
      call: {
        model: 'claude-sonnet-5-6',
        inputTokens: 3000,
        outputTokens: 900,
        stopReason: 'end_turn',
        spare: false,
      },
    });
    expect(create).toHaveBeenCalledTimes(1);
    expect(create.mock.calls[0]?.[0]).toEqual({
      model: 'claude-sonnet-5-6',
      max_tokens: TRACE_MAX_TOKENS,
      output_config: { effort: 'medium' },
      system: TRACE_PROMPT,
      messages: [
        {
          role: 'user',
          content: [
            { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: 'QUJD' } },
            { type: 'text', text: 'Outline the tools in this photo.' },
          ],
        },
      ],
    });
    expect(create.mock.calls[0]?.[1]).toEqual({ timeout: TRACE_DEADLINE_MS, maxRetries: 0 });
    expect(spend.reserve).toHaveBeenCalledWith(traceInputTokens(photo));
    expect(spend.charge).toHaveBeenCalledTimes(1);
    expect(traced.call?.costUsd).toBe(spend.charge.mock.calls[0]?.[0]);
    expect(traced.call?.costUsd).toBeGreaterThan(0);
    expect(spend.release).toHaveBeenCalledTimes(1);
  });

  it('counts the photo by its pixels, and reserves every output token', () => {
    const tokens = traceInputTokens(photo);
    expect(tokens).toBeGreaterThan((1568 * 1176) / 750);
    // Sonnet 5.6: $2 a million tokens in, $10 a million out.
    expect(traceCeilingUsd(0)).toBeCloseTo((TRACE_MAX_TOKENS * 10) / 1_000_000);
    expect(traceCeilingUsd(tokens)).toBeCloseTo((tokens * 2 + TRACE_MAX_TOKENS * 10) / 1_000_000);
  });

  it('charges a reply that is no trace, and fails', async () => {
    for (const message of [
      { content: [{ type: 'text', text: 'I cannot see a photo.' }] },
      { stop_reason: 'max_tokens' },
      { stop_reason: 'refusal' },
    ] as Partial<Anthropic.Message>[]) {
      const { client: fake } = client(message);
      const spend = budget();
      const traced = await tracePhoto([{ client: fake, budget: spend }], photo);
      expect(traced).toMatchObject({ ok: false, reason: 'failed', call: { inputTokens: 3000 } });
      expect(spend.charge).toHaveBeenCalledTimes(1);
    }
  });

  it('rests with no call when no account can pay', async () => {
    const { create, client: fake } = client({});
    const traced = await tracePhoto([{ client: fake, budget: budget(false) }], photo);
    expect(traced).toEqual({ ok: false, reason: 'resting' });
    expect(create).not.toHaveBeenCalled();
    expect(await tracePhoto([], photo)).toEqual({ ok: false, reason: 'resting' });
  });

  it('charges the ceiling for a call that broke, and nothing for one the API refused', async () => {
    const broken = client(new Error('socket hang up'));
    const spend = budget();
    expect(await tracePhoto([{ client: broken.client, budget: spend }], photo)).toEqual({
      ok: false,
      reason: 'failed',
      charged: true,
    });
    expect(spend.charge).toHaveBeenCalledWith(traceCeilingUsd(traceInputTokens(photo)));
    expect(spend.release).toHaveBeenCalledTimes(1);

    const turnedAway = client(refused(400));
    const none = budget();
    expect(await tracePhoto([{ client: turnedAway.client, budget: none }], photo)).toEqual({
      ok: false,
      reason: 'failed',
    });
    expect(none.charge).not.toHaveBeenCalled();
  });

  it('goes on to the own account when the spare one fails', async () => {
    const spare = client(refused(401));
    const own = client({});
    const failed = vi.fn(() => Promise.resolve());
    const traced = await tracePhoto(
      [
        { client: spare.client, budget: budget(), failed },
        { client: own.client, budget: budget() },
      ],
      photo
    );
    expect(failed).toHaveBeenCalledTimes(1);
    expect(traced).toMatchObject({ ok: true, call: { spare: false } });
  });

  it('marks a call that the spare account paid', async () => {
    const spare = client({});
    const traced = await tracePhoto(
      [{ client: spare.client, budget: budget(), failed: vi.fn(() => Promise.resolve()) }],
      photo
    );
    expect(traced).toMatchObject({ ok: true, call: { spare: true } });
  });
});
