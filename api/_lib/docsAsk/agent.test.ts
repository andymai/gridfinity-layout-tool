/**
 * The loop runs against scripted stream rounds, since CI holds no API key and
 * a test must not spend credits. Each round is the event stream and the final
 * message that the SDK's stream would give.
 */
import Anthropic from '@anthropic-ai/sdk';
import { describe, expect, it, vi } from 'vitest';
import { DEEP_MODEL, EFFORT, MODEL, QUICK_MODEL, runAgent, withDelta } from './agent.js';
import type {
  AgentEvent,
  AgentOptions,
  AgentProgress,
  PartialUsage,
  RoundBudget,
} from './agent.js';
import type { AskCorpus } from './corpus.js';
import type { TurnLevel } from './levels.js';
import { LAST_ROUND_NOTE, SYSTEM_PROMPT } from './prompt.js';
import { LAST_ROUND_EXTRA_TOKENS, estimateTokens, requestTokens } from './size.js';
import { costUsd } from './spend.js';
import { createToolRunner, toolDefinitions } from './tools.js';
import { z } from 'zod';
import type { ClientTool } from './clientTools.js';

const corpus: AskCorpus = {
  version: 'test',
  map: 'the page map',
  pages: {
    '/layouts/layers': {
      group: 'Layouts',
      title: 'Work in layers',
      url: 'https://gridfinitylayouttool.com/docs/layouts/layers',
      markdown: '# Work in layers {#layers}\n\nLayers stack bins.',
      labels: [],
    },
  },
};

interface Round {
  readonly events: unknown[];
  readonly content: unknown[];
  readonly stopReason: string;
  readonly usage?: typeof usage;
}

const usage = {
  input_tokens: 1000,
  output_tokens: 100,
  cache_read_input_tokens: 0,
  cache_creation_input_tokens: 0,
};
const readCall = {
  type: 'tool_use',
  id: 'toolu_1',
  name: 'read_page',
  input: { link: '/layouts/layers' },
};
const toolRound: Round = {
  events: [{ type: 'content_block_start', index: 0, content_block: readCall }],
  content: [readCall],
  stopReason: 'tool_use',
};
const answerRound: Round = {
  events: [
    {
      type: 'content_block_delta',
      index: 0,
      delta: { type: 'thinking_delta', thinking: 'The page says.' },
    },
    {
      type: 'content_block_delta',
      index: 1,
      delta: { type: 'text_delta', text: 'Layers stack bins.' },
    },
  ],
  content: [{ type: 'text', text: 'Layers stack bins.' }],
  stopReason: 'end_turn',
};

/** A stream that sends these events and then drops. */
interface Dropped {
  readonly events: unknown[];
  readonly dropped: Error;
}

function scripted(rounds: (Round | Dropped | Error)[]) {
  const calls: Anthropic.Beta.MessageCreateParamsStreaming[] = [];
  let next = 0;
  const stream = vi.fn((params: Anthropic.Beta.MessageCreateParamsStreaming) => {
    calls.push(structuredClone(params));
    const round = rounds[next++];
    if (round === undefined) throw new Error('no round left');
    if (round instanceof Error) {
      return {
        async *[Symbol.asyncIterator]() {
          yield* [];
          throw round;
        },
        finalMessage: () => Promise.reject(round),
      };
    }
    if ('dropped' in round) {
      return {
        async *[Symbol.asyncIterator]() {
          yield* round.events;
          throw round.dropped;
        },
        finalMessage: () => Promise.reject(round.dropped),
      };
    }
    return {
      async *[Symbol.asyncIterator]() {
        yield* round.events;
      },
      finalMessage: () =>
        Promise.resolve({
          id: `msg_${next}`,
          model: MODEL,
          usage: round.usage ?? usage,
          content: round.content,
          stop_reason: round.stopReason,
        }),
    };
  });
  const client = { beta: { messages: { stream } } } as unknown as Anthropic;
  return { client, calls };
}

function budget(open: () => boolean = () => true) {
  return {
    reserve: vi.fn(async (_inputTokens?: number) => open()),
    charge: vi.fn(async (_usd: number) => {}),
    release: vi.fn(async () => {}),
  } satisfies RoundBudget;
}

function options(
  client: Anthropic,
  events: AgentEvent[],
  roundBudget: RoundBudget = budget(),
  progress: AgentProgress = { generations: [], steps: [], links: [] }
): AgentOptions {
  return {
    client,
    corpus,
    door: 'docs',
    tools: toolDefinitions(corpus),
    messages: [{ role: 'user', content: 'How do layers work?' }],
    locale: 'en',
    run: createToolRunner(corpus, () => ({}), {}, 'https://gridfinitylayouttool.com'),
    send: (event) => events.push(event),
    budget: roundBudget,
    progress,
    signal: new AbortController().signal,
  };
}

describe('runAgent', () => {
  const layoutTool: ClientTool = {
    kind: 'read',
    label: () => 'Reading your layout',
    step: { key: 'readLayout' },
    output: z.object({}),
    format: () => '',
  };
  const browserCall = { type: 'tool_use', id: 'toolu_b', name: 'read_my_layout', input: {} };

  it('runs the server calls of a round, then waits for its browser calls', async () => {
    const mixed: Round = {
      events: [
        { type: 'content_block_start', index: 0, content_block: readCall },
        { type: 'content_block_start', index: 1, content_block: browserCall },
      ],
      content: [readCall, browserCall],
      stopReason: 'tool_use',
    };
    const { client, calls } = scripted([mixed]);
    const events: AgentEvent[] = [];
    const result = await runAgent({
      ...options(client, events),
      clientTools: new Map([['read_my_layout', layoutTool]]),
    });
    expect(calls).toHaveLength(1);
    expect(result.pending).toEqual({
      calls: [{ id: 'toolu_b', name: 'read_my_layout', input: {} }],
      rounds: 1,
    });
    const steps = events
      .filter((e) => e.type === 'step')
      .map((e) => e.type === 'step' && [e.id, e.state]);
    expect(steps).toEqual([
      ['toolu_1', 'running'],
      ['toolu_b', 'running'],
      ['toolu_1', 'done'],
      ['toolu_b', 'waiting'],
    ]);
    // A browser call returns the reader's data, so a trace gets no result for it.
    const [server, browser] = result.generations[0]?.toolCalls ?? [];
    expect(server?.result?.isError).toBe(false);
    expect(browser).toEqual({ name: 'read_my_layout', input: {} });
  });

  it('answers browser calls past the read limit itself and asks the reader nothing', async () => {
    const asks: Round = {
      events: [{ type: 'content_block_start', index: 0, content_block: browserCall }],
      content: [browserCall],
      stopReason: 'tool_use',
    };
    const { client, calls } = scripted([asks, answerRound]);
    const events: AgentEvent[] = [];
    const result = await runAgent({
      ...options(client, events),
      clientTools: new Map([['read_my_layout', layoutTool]]),
      clientResults: 16,
    });
    expect(result.pending).toBeNull();
    expect(calls[1]?.messages.at(-1)).toMatchObject({
      content: [{ tool_use_id: 'toolu_b', is_error: true }],
    });
    expect(events).toContainEqual(expect.objectContaining({ id: 'toolu_b', state: 'error' }));
    expect(result.generations[0]?.toolCalls).toEqual([{ name: 'read_my_layout', input: {} }]);
  });

  it('counts the rounds of a turn across a resume', async () => {
    const { client, calls } = scripted([answerRound]);
    const result = await runAgent({ ...options(client, []), firstRound: 5 });
    expect(calls[0]?.tool_choice).toEqual({ type: 'none' });
    expect(result.pending).toBeNull();
    const none = scripted([]);
    expect((await runAgent({ ...options(none.client, []), firstRound: 6 })).answer).toBe('');
    expect(none.calls).toHaveLength(0);
  });

  it('sends a plan after its step, with the handle that the model reads', async () => {
    const planCall = {
      type: 'tool_use',
      id: 'toolu_plan',
      name: 'plan_layout',
      input: {
        grid: { width: 3, depth: 2 },
        bins: [{ label: 'M3', width: 1, depth: 1, height: 3 }],
      },
    };
    const planRound: Round = {
      events: [{ type: 'content_block_start', index: 0, content_block: planCall }],
      content: [planCall],
      stopReason: 'tool_use',
    };
    const { client, calls } = scripted([planRound, answerRound]);
    const events: AgentEvent[] = [];
    await runAgent(options(client, events));

    const kinds = events.map((e) => (e.type === 'step' ? `step:${e.state}` : e.type));
    expect(kinds.slice(0, 4)).toEqual(['step:running', 'message', 'step:done', 'plan']);
    const plan = events.find((e) => e.type === 'plan');
    const result = calls[1]?.messages.at(-1)?.content;
    expect(JSON.stringify(result)).toContain(
      `Plan handle: ${plan?.type === 'plan' ? plan.plan.handle : '?'}.`
    );
  });

  it('runs a tool, sends the steps, and answers in the next round', async () => {
    const { client, calls } = scripted([toolRound, answerRound]);
    const events: AgentEvent[] = [];
    const held = budget();
    const result = await runAgent(options(client, events, held));

    expect(events.map((e) => (e.type === 'step' ? `step:${e.state}:${e.label}` : e.type))).toEqual([
      'step:running:Opening a page',
      'message',
      'step:done:Reading Layouts › Work in layers',
      'thinking',
      'text',
      'message',
    ]);
    // A panel that translates labels gets each one as a key and its values.
    expect(events.filter((e) => e.type === 'step')).toMatchObject([
      { key: 'placeholder.read' },
      { key: 'readPage', vars: { group: 'Layouts', title: 'Work in layers' } },
    ]);
    expect(result).toMatchObject({
      answer: 'Layers stack bins.',
      steps: ['Reading Layouts › Work in layers'],
      links: ['/layouts/layers'],
      stopReason: 'end_turn',
    });
    expect(result.generations.map((g) => g.toolCalls)).toEqual([
      [
        {
          name: 'read_page',
          input: { link: '/layouts/layers' },
          result: { content: expect.stringContaining('Layers') as string, isError: false },
        },
      ],
      [],
    ]);
    expect(held.charge).toHaveBeenCalledTimes(2);
    expect(held.reserve).toHaveBeenCalledTimes(2);
    expect(held.release).toHaveBeenCalledTimes(2);
    // Each round holds money for the request that it sends, which grows with each tool result.
    const sizes = held.reserve.mock.calls.map(([tokens]) => tokens ?? 0);
    expect(sizes[0]).toBeGreaterThan(0);
    expect(sizes[1]).toBeGreaterThan(sizes[0] ?? 0);
    expect(calls[1]?.messages.at(-1)).toEqual({
      role: 'user',
      content: [
        {
          type: 'tool_result',
          tool_use_id: 'toolu_1',
          content: corpus.pages['/layouts/layers']?.markdown,
        },
      ],
    });
  });

  it('sends back no call from before a fallback, and runs only the calls after it', async () => {
    const declined = { ...readCall, id: 'toolu_0' };
    const fallbackRound: Round = {
      events: [
        { type: 'content_block_start', index: 1, content_block: declined },
        { type: 'content_block_start', index: 3, content_block: readCall },
      ],
      content: [
        { type: 'thinking', thinking: 'first model', signature: 'sig' },
        declined,
        { type: 'fallback', from: { model: MODEL }, to: { model: 'claude-sonnet-5-5' } },
        readCall,
      ],
      stopReason: 'tool_use',
    };
    const { client, calls } = scripted([fallbackRound, answerRound]);
    const events: AgentEvent[] = [];
    await runAgent(options(client, events));
    const finalStep = (id: string) =>
      events.filter((e) => e.type === 'step' && e.id === id).at(-1) as { state: string };
    expect(finalStep('toolu_0').state).toBe('error');
    expect(finalStep('toolu_1').state).toBe('done');
    const sentBack = calls[1]?.messages.at(-2);
    expect(sentBack?.role).toBe('assistant');
    expect((sentBack?.content as { type: string }[]).map((block) => block.type)).toEqual([
      'fallback',
      'tool_use',
    ]);
    expect(calls[1]?.messages.at(-1)).toMatchObject({
      content: [{ type: 'tool_result', tool_use_id: 'toolu_1' }],
    });
  });

  const lastNote = { role: 'system', content: LAST_ROUND_NOTE };
  const noticesOf = (events: AgentEvent[]) => events.filter((e) => e.type === 'notice');
  const reporting = (tokens: number): Round => ({
    ...toolRound,
    usage: { ...usage, cache_read_input_tokens: tokens - 1100 },
  });

  it('answers in one last round when the round before reported more than the size budget leaves', async () => {
    const { client, calls } = scripted([reporting(150_000), answerRound]);
    const events: AgentEvent[] = [];
    const held = budget();
    const asked = { ...options(client, events, held), sizeBudget: 150_000 };
    const result = await runAgent(asked);
    expect(calls).toHaveLength(2);
    expect(calls[1]?.tool_choice).toEqual({ type: 'none' });
    expect(result.answer).toBe('Layers stack bins.');
    expect(noticesOf(events)).toEqual([]);
    expect(asked.progress.sizeLimit).toBe(true);
    expect(held.reserve.mock.calls[1]?.[0]).toBeGreaterThanOrEqual(
      150_000 + estimateTokens(calls[1]?.messages.at(-2)?.content) + estimateTokens(lastNote)
    );
  });

  it('answers a turn that comes back from the browser over the size budget', async () => {
    const { client, calls } = scripted([answerRound]);
    const events: AgentEvent[] = [];
    const back = options(client, events);
    const result = await runAgent({
      ...back,
      firstRound: 2,
      sizeBudget: 150_000,
      sizeFloor: 150_001,
    });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.tool_choice).toEqual({ type: 'none' });
    expect(calls[0]?.messages).toEqual([...back.messages, lastNote]);
    expect(result.answer).toBe('Layers stack bins.');
    expect(noticesOf(events)).toEqual([]);
  });

  it('gives the last round no more than its extra room, the note included', async () => {
    const most = 150_000 + LAST_ROUND_EXTRA_TOKENS - estimateTokens(lastNote);
    const resumed = { firstRound: 2, sizeBudget: 150_000 };
    const fits = scripted([answerRound]);
    await runAgent({ ...options(fits.client, []), ...resumed, sizeFloor: most });
    expect(fits.calls).toHaveLength(1);

    const over = scripted([answerRound]);
    const events: AgentEvent[] = [];
    const asked = options(over.client, events);
    await runAgent({ ...asked, ...resumed, sizeFloor: most + 1 });
    expect(over.calls).toHaveLength(0);
    expect(noticesOf(events)).toEqual([{ type: 'notice', code: 'tooLong' }]);
    expect(asked.progress.sizeLimit).toBe(true);
  });

  it('stops after a tool round whose results pass the extra room', async () => {
    const { client, calls } = scripted([reporting(200_000), answerRound]);
    const events: AgentEvent[] = [];
    await runAgent({ ...options(client, events), sizeBudget: 150_000 });
    expect(calls).toHaveLength(1);
    expect(noticesOf(events)).toEqual([{ type: 'notice', code: 'tooLong' }]);
  });

  it.each([
    ['tooLong', 'end_turn'],
    ['tooLong', 'stop_sequence'],
    ['truncated', 'max_tokens'],
    ['refusal', 'refusal'],
  ])('sends only %s when the last round for size ends on %s with no text', async (code, stop) => {
    const { client, calls } = scripted([
      reporting(150_000),
      { events: [], content: [], stopReason: stop },
    ]);
    const events: AgentEvent[] = [];
    const result = await runAgent({ ...options(client, events), sizeBudget: 150_000 });
    expect(calls).toHaveLength(2);
    expect(result.answer).toBe('');
    expect(noticesOf(events)).toEqual([{ type: 'notice', code }]);
  });

  it('rests when the budget refuses the last round for size', async () => {
    const { client, calls } = scripted([reporting(150_000), answerRound]);
    const events: AgentEvent[] = [];
    let rounds = 0;
    const held = budget(() => rounds++ < 1);
    await runAgent({ ...options(client, events, held), sizeBudget: 150_000 });
    expect(calls).toHaveLength(1);
    expect(noticesOf(events)).toMatchObject([{ code: 'resting' }]);
  });

  it('writes the note one time when the size limit comes at the last allowed round', async () => {
    const { client, calls } = scripted([
      toolRound,
      toolRound,
      toolRound,
      toolRound,
      reporting(150_000),
      answerRound,
    ]);
    const asked = { ...options(client, []), sizeBudget: 150_000 };
    await runAgent(asked);
    expect(calls).toHaveLength(6);
    expect(calls[5]?.messages.filter((m) => m.content === LAST_ROUND_NOTE)).toHaveLength(1);
    expect(calls[5]?.messages.at(-1)).toEqual(lastNote);
    expect(asked.progress.sizeLimit).toBe(true);
  });

  it('marks no size limit on a question that stays under it', async () => {
    const { client, calls } = scripted([toolRound, answerRound]);
    const asked = { ...options(client, []), sizeBudget: 150_000 };
    await runAgent(asked);
    expect(calls[1]?.tool_choice).toBeUndefined();
    expect(asked.progress.sizeLimit).toBeUndefined();
  });

  it('starts from the size that the handler counted for the chat', async () => {
    const { client, calls } = scripted([answerRound]);
    const events: AgentEvent[] = [];
    await runAgent({ ...options(client, events), sizeBudget: 150_000, sizeFloor: 150_001 });
    expect(calls).toHaveLength(0);
    expect(events.at(-1)).toEqual({ type: 'notice', code: 'tooLong' });
  });

  it('answers without tools, after the note, when a tool round fills the chat', async () => {
    const { client, calls } = scripted([toolRound, answerRound]);
    const events: AgentEvent[] = [];
    const first = requestTokens(corpus, 'docs', toolDefinitions(corpus), [
      { role: 'user', content: 'How do layers work?' },
    ]);
    const result = await runAgent({ ...options(client, events), sizeBudget: first + 50 });
    expect(calls).toHaveLength(2);
    expect(calls[0]?.tool_choice).toBeUndefined();
    expect(calls[1]?.tool_choice).toEqual({ type: 'none' });
    expect(calls[1]?.messages.at(-2)).toMatchObject({
      role: 'user',
      content: [{ type: 'tool_result', tool_use_id: 'toolu_1' }],
    });
    expect(calls[1]?.messages.at(-1)).toEqual(lastNote);
    expect(result.answer).toBe('Layers stack bins.');
    expect(noticesOf(events)).toEqual([]);
  });

  it('asks with the cache, the fallback and the thinking binding', async () => {
    const { client, calls } = scripted([answerRound]);
    await runAgent(options(client, []));
    expect(calls[0]).toMatchObject({
      model: MODEL,
      fallbacks: [{ model: 'claude-sonnet-5-5' }],
      cache_control: { type: 'ephemeral' },
      thinking: {
        type: 'adaptive',
        display: 'summarized',
        block_binding: { prefix_mismatch_behavior: 'drop_block' },
      },
      system: [
        { type: 'text', text: SYSTEM_PROMPT },
        { type: 'text', text: 'the page map', cache_control: { type: 'ephemeral', ttl: '1h' } },
      ],
    });
    expect(calls[0]?.cache_control).toEqual({ type: 'ephemeral' });
    expect(calls[0]?.system).toEqual([
      { type: 'text', text: SYSTEM_PROMPT },
      { type: 'text', text: 'the page map', cache_control: { type: 'ephemeral', ttl: '1h' } },
    ]);
    expect(calls[0]?.betas).toEqual([
      'thinking-binding-controls-2026-08-01',
      'server-side-fallback-2026-07-01',
    ]);
    expect(calls[0]?.tool_choice).toBeUndefined();
    expect(calls[0]?.output_config).toEqual({ effort: EFFORT });
  });

  // Text before a tool call is the model's narration, not its answer.
  it('never sends the text that comes before a tool call in its round', async () => {
    const narrated: Round = {
      events: [
        {
          type: 'content_block_delta',
          index: 0,
          delta: { type: 'text_delta', text: 'The reader wants the design read first.' },
        },
        { type: 'content_block_start', index: 1, content_block: readCall },
      ],
      content: [{ type: 'text', text: 'The reader wants the design read first.' }, readCall],
      stopReason: 'tool_use',
    };
    const { client } = scripted([narrated, answerRound]);
    const events: AgentEvent[] = [];
    await runAgent(options(client, events));
    const texts = events.flatMap((event) => (event.type === 'text' ? [event.text] : []));
    expect(texts.join('')).toBe('Layers stack bins.');
  });

  it('streams a long answer once it passes the held start', async () => {
    const long = 'Layers stack bins. '.repeat(40);
    const halves = [long.slice(0, 300), long.slice(300)];
    const streamed: Round = {
      events: halves.map((text) => ({
        type: 'content_block_delta',
        index: 0,
        delta: { type: 'text_delta', text },
      })),
      content: [{ type: 'text', text: long }],
      stopReason: 'end_turn',
    };
    const { client } = scripted([streamed]);
    const events: AgentEvent[] = [];
    await runAgent(options(client, events));
    const texts = events.flatMap((event) => (event.type === 'text' ? [event.text] : []));
    expect(texts).toEqual(halves);
  });

  describe('after the reader applied each change that waited', () => {
    const halves = [
      'The bin is taller. '.repeat(3).slice(0, 50),
      'It fits. '.repeat(6).slice(0, 50),
    ];
    const short: Round = {
      events: halves.map((text) => ({
        type: 'content_block_delta',
        index: 0,
        delta: { type: 'text_delta', text },
      })),
      content: [{ type: 'text', text: halves.join('') }],
      stopReason: 'end_turn',
    };
    const shortThenCall: Round = {
      events: [...short.events, ...toolRound.events],
      content: [...short.content, readCall],
      stopReason: 'tool_use',
    };
    const shown = async (rounds: Round[], set: Partial<AgentOptions>) => {
      const events: AgentEvent[] = [];
      await runAgent({ ...options(scripted(rounds).client, events), firstRound: 1, ...set });
      return events.flatMap((event) => {
        if (event.type === 'text') return [event.text];
        return event.type === 'step' ? [event.state] : [];
      });
    };

    it('streams a short answer from its first word', async () => {
      expect(halves.join('')).toHaveLength(100);
      expect(await shown([short], { changesApplied: true })).toEqual(halves);
    });

    it('holds a short answer after any other result', async () => {
      expect(await shown([short], { changesApplied: false })).toEqual([halves.join('')]);
    });

    it('starts a step after the text that came before its call, and holds each later round', async () => {
      expect(await shown([shortThenCall, shortThenCall, short], { changesApplied: true })).toEqual([
        ...halves,
        'running',
        'done',
        'running',
        'done',
        halves.join(''),
      ]);
    });

    describe('when the stream breaks', () => {
      const textEvent = (text: string) => ({
        type: 'content_block_delta',
        index: 0,
        delta: { type: 'text_delta', text },
      });
      const broken = (events: unknown[], dropped: Error = new Error('terminated')): Dropped => ({
        events,
        dropped,
      });
      const redo = { type: 'redo', steps: [] };
      const text = (part: string) => ({ type: 'text', text: part });
      const resumed = (
        rounds: Parameters<typeof scripted>[0],
        set: (events: AgentEvent[]) => Partial<AgentOptions> = () => ({})
      ) => {
        const { client, calls } = scripted(rounds);
        const events: AgentEvent[] = [];
        const run = runAgent({
          ...options(client, events),
          firstRound: 1,
          changesApplied: true,
          ...set(events),
        });
        return { run, calls, events };
      };

      it('takes a short text back and tries the round again', async () => {
        const { run, calls, events } = resumed([broken([textEvent(halves[0])]), short]);
        expect((await run).answer).toBe(halves.join(''));
        expect(calls).toHaveLength(2);
        expect(events.slice(0, 4)).toEqual([text(halves[0]), redo, ...halves.map(text)]);
      });

      it('moves a round of Quick to Standard', async () => {
        const reset = new Anthropic.APIConnectionError({ message: 'reset' });
        const { run, calls, events } = resumed(
          [broken([textEvent(halves[0])], reset), short],
          () => ({
            quick: {
              budget: budget(),
              start: { on: 'quick' },
              takeStepUp: () => Promise.resolve(null),
            },
          })
        );
        expect((await run).level).toEqual({ on: 'standard', stepUp: 'failed' });
        expect(calls.map((call) => call.model)).toEqual([QUICK_MODEL, MODEL]);
        expect(events.slice(0, 4)).toEqual([text(halves[0]), redo, ...halves.map(text)]);
      });

      it('moves a round of the spare account to the main key', async () => {
        const reset = new Anthropic.APIConnectionError({ message: 'reset' });
        const spare = scripted([broken([textEvent(halves[0])], reset)]);
        const failed = vi.fn(async (_error: unknown) => {});
        const { run, calls, events } = resumed([short], () => ({
          spare: { client: spare.client, budget: budget(), quickBudget: budget(), failed },
        }));
        expect((await run).answer).toBe(halves.join(''));
        expect(spare.calls).toHaveLength(1);
        expect(calls).toHaveLength(1);
        expect(failed).toHaveBeenCalledExactlyOnceWith(reset);
        expect(events.slice(0, 4)).toEqual([text(halves[0]), redo, ...halves.map(text)]);
      });

      it('leaves no text and gives the last error when each try fails', async () => {
        const { run, calls, events } = resumed(
          ['first', 'second', 'third'].map((message) =>
            broken([textEvent(halves[0])], new Error(message))
          )
        );
        await expect(run).rejects.toThrow('third');
        expect(calls).toHaveLength(3);
        const once = [text(halves[0]), redo];
        expect(events).toEqual([...once, ...once, ...once]);
      });

      it('leaves no text after an API error that gets no second try', async () => {
        const reset = new Anthropic.APIConnectionError({ message: 'reset' });
        const { run, calls, events } = resumed([broken([textEvent(halves[0])], reset), short]);
        await expect(run).rejects.toBe(reset);
        expect(calls).toHaveLength(1);
        expect(events).toEqual([text(halves[0]), redo]);
      });

      it('tries again after 279 characters', async () => {
        const { run, calls } = resumed([broken([textEvent('a'.repeat(279))]), short]);
        await run;
        expect(calls).toHaveLength(2);
      });

      it.each([
        ['a thinking text', [answerRound.events[0], textEvent('Short.')]],
        ['a step', [textEvent('Short.'), ...toolRound.events]],
        ['280 characters', [textEvent('a'.repeat(140)), textEvent('a'.repeat(140))]],
      ])('does not try again after %s', async (_name, sent) => {
        const { run, calls, events } = resumed([broken(sent), short]);
        await expect(run).rejects.toThrow('terminated');
        expect(calls).toHaveLength(1);
        expect(events.some((event) => event.type === 'redo')).toBe(false);
      });

      it('sends no redo and makes no second try after a stop by the reader', async () => {
        const reader = new AbortController();
        const { run, calls, events } = resumed([broken([textEvent(halves[0])]), short], (sent) => ({
          signal: reader.signal,
          send: (event) => {
            sent.push(event);
            reader.abort();
          },
        }));
        await expect(run).rejects.toThrow('terminated');
        expect(calls).toHaveLength(1);
        expect(events).toEqual([text(halves[0])]);
      });

      it('does not try a finished round again when its charge fails', async () => {
        const held = budget();
        held.charge.mockRejectedValueOnce(new Error('no store'));
        const { run, calls, events } = resumed([short, short], () => ({ budget: held }));
        await expect(run).rejects.toThrow('no store');
        expect(calls).toHaveLength(1);
        expect(events).toEqual(halves.map(text));
      });
    });
  });

  it.each([
    { door: 'docs', set: {}, model: 'claude-sonnet-5-6', effort: 'medium' },
    { door: 'app', set: {}, model: 'claude-sonnet-5-6', effort: 'medium' },
    { door: 'app', set: { model: DEEP_MODEL }, model: 'claude-opus-5-6', effort: 'high' },
  ] as const)('asks $model at $effort effort for the $door door', async (asked) => {
    const { client, calls } = scripted([answerRound]);
    await runAgent({ ...options(client, []), door: asked.door, ...asked.set });
    expect(calls[0]).toMatchObject({
      model: asked.model,
      output_config: { effort: asked.effort },
    });
  });

  // The API refuses a request whose list names a model that the asked model may not fall back to.
  it.each(['claude-opus-5-5', 'claude-sonnet-5-5'])(
    'leaves the fallback of %s to the API when the eval asks it',
    async (model) => {
      const { client, calls } = scripted([answerRound]);
      await runAgent({ ...options(client, []), model });
      expect(calls[0]?.fallbacks).toBe('default');
    }
  );

  it('answers a Deep question that the model declines on another Opus', async () => {
    const { client, calls } = scripted([answerRound]);
    await runAgent({ ...options(client, []), model: DEEP_MODEL });
    expect(calls[0]).toMatchObject({
      model: 'claude-opus-5-6',
      fallbacks: [{ model: 'claude-opus-5-5' }],
    });
  });

  it('asks on the model and effort that a caller sets', async () => {
    const { client, calls } = scripted([answerRound]);
    await runAgent({ ...options(client, []), model: 'claude-opus-5-5', effort: 'low' });
    expect(calls[0]).toMatchObject({
      model: 'claude-opus-5-5',
      output_config: { effort: 'low' },
    });
  });

  describe('with Quick', () => {
    const cutoutCall = {
      type: 'tool_use',
      id: 'toolu_cut',
      name: 'propose_cutout_changes',
      input: {},
    };
    const cutoutRound: Round = {
      events: [],
      content: [readCall, cutoutCall],
      stopReason: 'tool_use',
    };
    const takeStepUp = () => Promise.resolve(() => Promise.resolve());
    function onQuick(
      rounds: Parameters<typeof scripted>[0],
      open = { quick: true, standard: true }
    ) {
      const { client, calls } = scripted(rounds);
      const events: AgentEvent[] = [];
      const standard = budget(() => open.standard);
      const quick = budget(() => open.quick);
      const run = runAgent({
        ...options(client, events, standard),
        quick: { budget: quick, start: { on: 'quick' }, takeStepUp },
      });
      return { run, calls, events, standard, quick };
    }

    it('asks the small model from its own budget, with no server-side fallback', async () => {
      const { run, calls, standard, quick } = onQuick([answerRound]);
      expect((await run).level).toEqual({ on: 'quick' });
      expect(calls[0]).toMatchObject({ model: QUICK_MODEL, output_config: { effort: 'high' } });
      expect(calls[0]).not.toHaveProperty('fallbacks');
      expect(calls[0]?.betas).toEqual(['thinking-binding-controls-2026-08-01']);
      expect(quick.charge).toHaveBeenCalledTimes(1);
      expect(standard.reserve).not.toHaveBeenCalled();
    });

    it('asks each round of a question and of its resume at high effort', async () => {
      const waits: Round = { events: [], content: [browserCall], stopReason: 'tool_use' };
      const { client, calls } = scripted([toolRound, waits, toolRound, answerRound]);
      const asked: AgentOptions = {
        ...options(client, []),
        door: 'app',
        clientTools: new Map([['read_my_layout', layoutTool]]),
        quick: { budget: budget(), start: { on: 'quick' }, takeStepUp },
      };
      const { pending } = await runAgent(asked);
      expect(pending?.rounds).toBe(2);
      await runAgent({ ...asked, firstRound: pending?.rounds, clientResults: 1 });
      expect(calls.map((call) => [call.model, call.output_config])).toEqual(
        Array.from({ length: 4 }, () => ['claude-haiku-5-5', { effort: 'high' }])
      );
    });

    it('lets Standard plan a cutout change, from the same messages, and stays there', async () => {
      const { run, calls, events, standard, quick } = onQuick([
        cutoutRound,
        toolRound,
        answerRound,
      ]);
      const result = await run;
      expect(calls.map((call) => [call.model, call.output_config?.effort])).toEqual([
        [QUICK_MODEL, 'high'],
        [MODEL, 'medium'],
        [MODEL, 'medium'],
      ]);
      expect(calls[1]?.messages).toEqual(calls[0]?.messages);
      expect(result.level).toEqual({ on: 'standard', stepUp: 'cutouts' });
      expect(result.pending).toBeNull();
      expect(events.find((event) => event.type === 'redo')).toEqual({
        type: 'redo',
        steps: ['toolu_1', 'toolu_cut'],
      });
      // The dropped round never becomes a part of the turn, but it was billed.
      const sent = events.flatMap((event) => (event.type === 'message' ? [event.content] : []));
      expect(sent).toEqual([toolRound.content, answerRound.content]);
      expect(result.generations).toHaveLength(3);
      expect(quick.charge).toHaveBeenCalledTimes(1);
      expect(standard.charge).toHaveBeenCalledTimes(2);
    });

    it.each([
      { set: [], pockets: { toolSet: 'x' } },
      { set: [], pack: {} },
      { set: [], raised: [] },
    ])('lets Standard plan a design change with pockets too: %o', async (input) => {
      const change = { type: 'tool_use', id: 'toolu_d', name: 'propose_design_changes', input };
      const { run } = onQuick([
        { events: [], content: [change], stopReason: 'tool_use' },
        answerRound,
      ]);
      expect((await run).level).toEqual({ on: 'standard', stepUp: 'cutouts' });
    });

    it.each(['asked', 'refused'] as const)(
      'asks Standard at its own effort when a question starts there: %s',
      async (stepUp) => {
        const { client, calls } = scripted([answerRound]);
        const start = { on: 'standard', stepUp } as const;
        await runAgent({
          ...options(client, []),
          quick: { budget: budget(), start, takeStepUp },
        });
        expect(calls[0]).toMatchObject({ model: MODEL, output_config: { effort: 'medium' } });
      }
    );

    it('keeps a design change without pockets on Quick', async () => {
      const change = {
        type: 'tool_use',
        id: 'toolu_d',
        name: 'propose_design_changes',
        input: { set: [{ path: 'height', value: 4 }] },
      };
      const { run } = onQuick([
        { events: [], content: [change], stopReason: 'tool_use' },
        answerRound,
      ]);
      expect((await run).level).toEqual({ on: 'quick' });
    });

    it('answers on Standard when the connection to the small model drops before the reader sees it', async () => {
      const dropped = new Anthropic.APIConnectionError({ message: 'reset' });
      const { run, quick } = onQuick([dropped, answerRound]);
      expect((await run).level).toEqual({ on: 'standard', stepUp: 'failed' });
      // It could have been billed, so it counts.
      expect(quick.charge).toHaveBeenCalledTimes(1);
    });

    it('keeps the billed round of Quick on record when Standard then fails', async () => {
      const { client } = scripted([cutoutRound, new Anthropic.APIUserAbortError()]);
      const progress: AgentProgress = { generations: [], steps: [], links: [] };
      await expect(
        runAgent({
          ...options(client, [], budget(), progress),
          quick: { budget: budget(), start: { on: 'quick' }, takeStepUp },
        })
      ).rejects.toThrow();
      expect(progress.generations).toHaveLength(1);
      expect(progress.level).toEqual({ on: 'standard', stepUp: 'cutouts' });
    });

    it('answers on Standard what the small model declines, and shows no refusal', async () => {
      const { run, events } = onQuick([{ ...answerRound, stopReason: 'refusal' }, answerRound]);
      const result = await run;
      expect(result.level).toEqual({ on: 'standard', stepUp: 'declined' });
      expect(result.answer).toBe('Layers stack bins.');
      expect(events.some((event) => event.type === 'notice')).toBe(false);
    });

    it('shows the refusal when Standard has no money for it', async () => {
      const { run, events } = onQuick([{ ...answerRound, stopReason: 'refusal' }], {
        quick: true,
        standard: false,
      });
      expect((await run).level).toEqual({ on: 'quick' });
      expect(events.at(-1)).toEqual({ type: 'notice', code: 'refusal' });
      // The round of Quick stays, so the panel keeps what it showed of it.
      expect(events.some((event) => event.type === 'redo')).toBe(false);
    });

    it('stays on Quick when Standard drops and has no money to try again', async () => {
      const { client } = scripted([cutoutRound, new Error('terminated'), answerRound]);
      let standardCalls = 0;
      const result = await runAgent({
        ...options(
          client,
          [],
          budget(() => ++standardCalls === 1)
        ),
        quick: { budget: budget(), start: { on: 'quick' }, takeStepUp },
      });
      expect(standardCalls).toBe(2);
      expect(result.level).toEqual({ on: 'quick' });
      expect(result.generations[0]?.toolCalls.map(({ name }) => name)).toContain(cutoutCall.name);
    });

    it('rests only when neither budget takes the round', async () => {
      const handed = onQuick([answerRound], { quick: false, standard: true });
      expect((await handed.run).level).toEqual({ on: 'standard' });
      expect(handed.calls[0]?.model).toBe(MODEL);
      const empty = onQuick([], { quick: false, standard: false });
      // No round ran, so the level is the one that the reader asked for.
      expect((await empty.run).level).toEqual({ on: 'quick' });
      expect(empty.events.at(-1)).toMatchObject({ type: 'notice', code: 'resting' });
    });
  });

  describe('with a spare account', () => {
    const noCredit = new Anthropic.APIError(
      400,
      {
        type: 'error',
        error: { type: 'invalid_request_error', message: 'Your credit balance is too low' },
      },
      undefined,
      new Headers()
    );
    const busy = new Anthropic.APIError(
      429,
      { type: 'error', error: { type: 'rate_limit_error', message: 'Slow down' } },
      undefined,
      new Headers()
    );
    const reset = new Anthropic.APIConnectionError({ message: 'reset' });
    const cutoutRound: Round = {
      events: [],
      content: [{ type: 'tool_use', id: 'toolu_cut', name: 'propose_cutout_changes', input: {} }],
      stopReason: 'tool_use',
    };
    const takeStepUp = () => Promise.resolve(() => Promise.resolve());

    function withSpare(
      script: { own?: Parameters<typeof scripted>[0]; spare?: Parameters<typeof scripted>[0] },
      {
        ownOpen = true,
        spareOpen = true,
        quickOpen = true,
        start,
      }: { ownOpen?: boolean; spareOpen?: boolean; quickOpen?: boolean; start?: TurnLevel } = {}
    ) {
      const own = scripted(script.own ?? []);
      const other = scripted(script.spare ?? []);
      const events: AgentEvent[] = [];
      // As in spareFor: one failure closes the account for the rest of the answer.
      let out = false;
      const budgets = {
        own: budget(() => ownOpen),
        spare: budget(() => spareOpen && !out),
        spareQuick: budget(() => spareOpen && !out),
        quick: budget(() => quickOpen),
      };
      const failed = vi.fn(async (_error: unknown) => {
        out = true;
      });
      const run = runAgent({
        ...options(own.client, events, budgets.own),
        spare: {
          client: other.client,
          budget: budgets.spare,
          quickBudget: budgets.spareQuick,
          failed,
        },
        ...(start === undefined ? {} : { quick: { budget: budgets.quick, start, takeStepUp } }),
      });
      return { run, own: own.calls, spare: other.calls, events, budgets, failed };
    }

    it('answers on Standard from it first, and leaves the own money alone', async () => {
      const { run, own, spare, budgets } = withSpare(
        { spare: [toolRound, answerRound] },
        { start: { on: 'standard' } }
      );
      const result = await run;
      expect(own).toHaveLength(0);
      expect(spare.map((call) => call.model)).toEqual([MODEL, MODEL]);
      expect(result.level).toEqual({ on: 'standard' });
      expect(result.answer).toBe('Layers stack bins.');
      expect(result.generations.map((generation) => generation.spare)).toEqual([true, true]);
      expect(budgets.spare.charge).toHaveBeenCalledTimes(2);
      expect(budgets.own.reserve).not.toHaveBeenCalled();
      expect(budgets.quick.reserve).not.toHaveBeenCalled();
    });

    it('answers from the own account once its money is used up, and before Quick', async () => {
      const { run, spare, budgets } = withSpare(
        { own: [answerRound] },
        { spareOpen: false, start: { on: 'standard' } }
      );
      const result = await run;
      expect(result.level).toEqual({ on: 'standard' });
      expect(result.generations[0]).not.toHaveProperty('spare');
      expect(spare).toHaveLength(0);
      expect(budgets.own.charge).toHaveBeenCalledTimes(1);
      expect(budgets.quick.reserve).not.toHaveBeenCalled();
    });

    it('answers from the own account when it has no credit or is not reached', async () => {
      for (const error of [noCredit, busy, reset]) {
        const { run, own, failed } = withSpare(
          { own: [answerRound], spare: [error] },
          { start: { on: 'standard' } }
        );
        expect((await run).level).toEqual({ on: 'standard' });
        expect(own.map((call) => call.model)).toEqual([MODEL]);
        expect(failed).toHaveBeenCalledExactlyOnceWith(error);
      }
    });

    it('answers on Quick from it first, held at the price of Quick', async () => {
      const { run, own, spare, budgets } = withSpare(
        { spare: [toolRound, answerRound] },
        { start: { on: 'quick' } }
      );
      const result = await run;
      expect(result.level).toEqual({ on: 'quick' });
      expect(own).toHaveLength(0);
      expect(spare.map((call) => call.model)).toEqual([QUICK_MODEL, QUICK_MODEL]);
      expect(result.generations.map((generation) => generation.spare)).toEqual([true, true]);
      expect(budgets.spareQuick.charge).toHaveBeenCalledTimes(2);
      expect(budgets.spare.reserve).not.toHaveBeenCalled();
      expect(budgets.quick.reserve).not.toHaveBeenCalled();
    });

    it.each([noCredit, busy, reset])(
      'answers on Quick from the own account when it fails: %s',
      async (error) => {
        const { run, own, budgets, failed } = withSpare(
          { own: [answerRound], spare: [error] },
          { start: { on: 'quick' } }
        );
        expect((await run).level).toEqual({ on: 'quick' });
        expect(own.map((call) => call.model)).toEqual([QUICK_MODEL]);
        expect(failed).toHaveBeenCalledExactlyOnceWith(error);
        expect(budgets.quick.charge).toHaveBeenCalledTimes(1);
      }
    );

    it('does a round of Quick again on Standard, with both levels on it', async () => {
      const { run, own, spare, events } = withSpare(
        { spare: [cutoutRound, answerRound] },
        { start: { on: 'quick' } }
      );
      expect((await run).level).toEqual({ on: 'standard', stepUp: 'cutouts' });
      expect(own).toHaveLength(0);
      expect(spare.map((call) => call.model)).toEqual([QUICK_MODEL, MODEL]);
      expect(events.filter((event) => event.type === 'redo')).toHaveLength(1);
    });

    it('lets Quick answer when the own money is used up and it has no credit', async () => {
      const { run, own, events, budgets, failed } = withSpare(
        { own: [answerRound], spare: [noCredit] },
        { ownOpen: false, start: { on: 'standard' } }
      );
      expect((await run).level).toEqual({ on: 'quick' });
      expect(own.map((call) => call.model)).toEqual([QUICK_MODEL]);
      expect(failed).toHaveBeenCalledExactlyOnceWith(noCredit);
      expect(budgets.spare.charge).not.toHaveBeenCalled();
      expect(events.some((event) => event.type === 'notice')).toBe(false);
    });

    it('keeps what Quick showed when it refuses the step up', async () => {
      const { run, events } = withSpare(
        { own: [answerRound], spare: [cutoutRound, noCredit] },
        { ownOpen: false, start: { on: 'quick' } }
      );
      expect((await run).level).toEqual({ on: 'quick' });
      expect(events.some((event) => event.type === 'redo')).toBe(false);
    });

    it('keeps what Quick showed when both accounts refuse the step up', async () => {
      const { run, events } = withSpare(
        { own: [noCredit, answerRound], spare: [cutoutRound, noCredit] },
        { start: { on: 'quick' } }
      );
      const result = await run;
      expect(result.level).toEqual({ on: 'quick' });
      expect(result.answer).toBe('Layers stack bins.');
      expect(events.some((event) => event.type === 'redo')).toBe(false);
    });

    it.each([
      { spare: [cutoutRound, answerRound] },
      { own: [answerRound], spare: [cutoutRound, noCredit] },
      { own: [cutoutRound, answerRound], spare: [noCredit] },
    ])('takes back the round of Quick once, before the first event of Standard', async (script) => {
      const { run, events } = withSpare(script, { start: { on: 'quick' } });
      expect((await run).level).toEqual({ on: 'standard', stepUp: 'cutouts' });
      expect(events.filter((event) => event.type === 'redo')).toHaveLength(1);
      expect(events.findIndex((event) => event.type === 'redo')).toBeLessThan(
        events.findIndex((event) => event.type === 'thinking')
      );
    });

    it.each([busy, reset])(
      'lets Quick answer when the own money is used up and it is not reached: %s',
      async (error) => {
        const { run, failed } = withSpare(
          { own: [answerRound], spare: [error] },
          { ownOpen: false, start: { on: 'standard' } }
        );
        expect((await run).level).toEqual({ on: 'quick' });
        expect(failed).toHaveBeenCalledExactlyOnceWith(error);
      }
    );

    it.each([undefined, { on: 'standard', stepUp: 'asked' } as const])(
      'names no rest until tomorrow for a call that can work again, with no Quick to answer: %o',
      async (start) => {
        const { run, events } = withSpare({ spare: [busy] }, { ownOpen: false, start });
        await expect(run).rejects.toThrow('Slow down');
        expect(events.some((event) => event.type === 'notice')).toBe(false);
        const empty = withSpare({ spare: [noCredit] }, { ownOpen: false, start });
        await empty.run;
        expect(empty.events.at(-1)).toMatchObject({ type: 'notice', code: 'resting' });
      }
    );

    it('shows an error to try again, and no rest, when Quick has no money either', async () => {
      const { run, events } = withSpare(
        { spare: [busy] },
        { ownOpen: false, quickOpen: false, start: { on: 'standard' } }
      );
      await expect(run).rejects.toThrow('Slow down');
      expect(events.some((event) => event.type === 'notice')).toBe(false);
    });

    it('counts a stream that only kept the connection open as one that showed nothing', async () => {
      const open = {
        type: 'content_block_delta',
        index: 0,
        delta: { type: 'thinking_delta', thinking: '' },
      };
      const quiet = { events: [open], dropped: reset };
      const first = withSpare(
        { own: [answerRound], spare: [quiet] },
        { ownOpen: false, start: { on: 'standard' } }
      );
      expect((await first.run).level).toEqual({ on: 'quick' });
      const stepped = withSpare(
        { own: [answerRound], spare: [cutoutRound, quiet] },
        { ownOpen: false, start: { on: 'quick' } }
      );
      expect((await stepped.run).level).toEqual({ on: 'quick' });
      expect(stepped.events.some((event) => event.type === 'redo')).toBe(false);
    });

    it('fails, with no second answer, when a stream of it breaks after the reader saw some of it', async () => {
      const dropped = {
        events: answerRound.events,
        dropped: new Anthropic.APIConnectionError({ message: 'reset' }),
      };
      const { run, own, budgets, failed } = withSpare({ own: [answerRound], spare: [dropped] });
      await expect(run).rejects.toThrow('reset');
      expect(own).toHaveLength(0);
      expect(budgets.spare.charge).toHaveBeenCalledTimes(1);
      expect(failed).not.toHaveBeenCalled();
    });
  });

  it('stops on a refusal and runs no tool from that round', async () => {
    const { client, calls } = scripted([{ ...toolRound, stopReason: 'refusal' }]);
    const events: AgentEvent[] = [];
    const result = await runAgent(options(client, events));
    expect(events.at(-1)).toEqual({ type: 'notice', code: 'refusal' });
    expect(result.steps).toEqual([]);
    expect(calls).toHaveLength(1);
  });

  it('never runs a tool call cut off at max_tokens', async () => {
    const { client } = scripted([{ ...toolRound, stopReason: 'max_tokens' }]);
    const events: AgentEvent[] = [];
    expect((await runAgent(options(client, events))).steps).toEqual([]);
    expect(events.at(-1)).toEqual({ type: 'notice', code: 'truncated' });
  });

  it('keeps no narration as the answer when a turn stops on a tool-call round', async () => {
    const narration = { type: 'text', text: 'The reader wants the design read first.' };
    const { client } = scripted([
      { ...toolRound, content: [narration, readCall], stopReason: 'max_tokens' },
    ]);
    const result = await runAgent(options(client, []));
    expect(result.answer).toBe('');
    expect(result.generations[0]?.text).toBe(narration.text);
  });

  it('forbids tools in the last round, so a long search still answers', async () => {
    const { client, calls } = scripted([
      toolRound,
      toolRound,
      toolRound,
      toolRound,
      toolRound,
      answerRound,
    ]);
    await runAgent(options(client, []));
    expect(calls).toHaveLength(6);
    expect(calls[4]?.tool_choice).toBeUndefined();
    expect(calls[5]?.tool_choice).toEqual({ type: 'none' });
  });

  it('tells the last round, after the results that it reads, that no tool runs and it must answer', async () => {
    const { client, calls } = scripted([
      toolRound,
      toolRound,
      toolRound,
      toolRound,
      toolRound,
      answerRound,
    ]);
    await runAgent(options(client, []));
    const note = { role: 'system', content: LAST_ROUND_NOTE };
    expect(calls[4]?.messages).not.toContainEqual(note);
    expect(calls[5]?.messages.at(-2)).toMatchObject({
      role: 'user',
      content: [{ type: 'tool_result' }],
    });
    expect(calls[5]?.messages.at(-1)).toEqual(note);
  });

  it('says that no answer came when the last round ends on thinking alone', async () => {
    const thinkingOnly: Round = {
      events: [
        {
          type: 'content_block_delta',
          index: 0,
          delta: { type: 'thinking_delta', thinking: 'One more arrangement.' },
        },
      ],
      content: [{ type: 'thinking', thinking: 'One more arrangement.', signature: 's' }],
      stopReason: 'end_turn',
    };
    const { client } = scripted([
      toolRound,
      toolRound,
      toolRound,
      toolRound,
      toolRound,
      thinkingOnly,
    ]);
    const events: AgentEvent[] = [];
    const result = await runAgent(options(client, events));
    expect(result.answer).toBe('');
    expect(events.at(-1)).toEqual({ type: 'notice', code: 'unfinished' });
  });

  it('sends no unfinished notice with an answer, or with a stop that has its own notice', async () => {
    const answered = scripted([answerRound]);
    const answeredEvents: AgentEvent[] = [];
    await runAgent(options(answered.client, answeredEvents));
    const cut = scripted([{ ...answerRound, content: [], stopReason: 'max_tokens' }]);
    const cutEvents: AgentEvent[] = [];
    await runAgent(options(cut.client, cutEvents));
    const codes = [...answeredEvents, ...cutEvents].flatMap((e) =>
      e.type === 'notice' ? [e.code] : []
    );
    expect(codes).toEqual(['truncated']);
  });

  it('tries a round again after a dropped stream', async () => {
    const { client, calls } = scripted([new Error('socket hang up'), answerRound]);
    expect((await runAgent(options(client, []))).answer).toBe('Layers stack bins.');
    expect(calls).toHaveLength(2);
  });

  const thinking = (text: string) => ({
    type: 'content_block_delta',
    index: 0,
    delta: { type: 'thinking_delta', thinking: text },
  });

  // The API sends an empty delta about once a second while the model thinks.
  it('tries a round again when the stream drops before any thinking has text', async () => {
    const { client, calls } = scripted([
      { events: [thinking(''), thinking('')], dropped: new Error('socket hang up') },
      answerRound,
    ]);
    const events: AgentEvent[] = [];
    expect((await runAgent(options(client, events))).answer).toBe('Layers stack bins.');
    expect(calls).toHaveLength(2);
    // The empty ones still go out, so the reader's connection stays open.
    expect(events.filter((event) => event.type === 'thinking' && event.text === '')).toHaveLength(
      2
    );
  });

  it('does not repeat a round whose thinking the reader has seen', async () => {
    const { client, calls } = scripted([
      { events: [thinking('The page says.')], dropped: new Error('socket hang up') },
      answerRound,
    ]);
    await expect(runAgent(options(client, []))).rejects.toThrow('socket hang up');
    expect(calls).toHaveLength(1);
  });

  it('holds money for each try of a round, and rests when the cap refuses the next try', async () => {
    const { client, calls } = scripted([new Error('socket hang up'), answerRound]);
    const events: AgentEvent[] = [];
    let tries = 0;
    const held = budget(() => tries++ < 1);
    await runAgent(options(client, events, held));
    expect(calls).toHaveLength(1);
    expect(held.reserve).toHaveBeenCalledTimes(2);
    expect(held.charge).toHaveBeenCalledTimes(1);
    expect(held.release).toHaveBeenCalledTimes(1);
    expect(events.at(-1)).toEqual({
      type: 'notice',
      code: 'resting',
      backAt: expect.stringMatching(/T00:00:00\.000Z$/) as unknown,
    });
  });

  it('stops between rounds once the day reaches the cap', async () => {
    const { client, calls } = scripted([toolRound, answerRound]);
    const events: AgentEvent[] = [];
    let rounds = 0;
    await runAgent(
      options(
        client,
        events,
        budget(() => rounds++ < 1)
      )
    );
    expect(calls).toHaveLength(1);
    expect(events.at(-1)).toEqual({
      type: 'notice',
      code: 'resting',
      backAt: expect.stringMatching(/T00:00:00\.000Z$/) as unknown,
    });
  });

  // What a first round of `options` can cost: its input and every output token it may write.
  const firstRoundEstimate = (): number =>
    costUsd(MODEL, {
      input_tokens: requestTokens(corpus, 'docs', toolDefinitions(corpus), [
        { role: 'user', content: 'How do layers work?' },
      ]),
      output_tokens: 16_000,
    });
  const failing = (error: Error) =>
    ({
      beta: {
        messages: {
          stream: () => ({
            async *[Symbol.asyncIterator]() {
              yield* [];
              throw error;
            },
            finalMessage: () => Promise.reject(error),
          }),
        },
      },
    }) as unknown as Anthropic;

  /** The charge for a round that connects for 10 seconds, and that the reader stops `seconds` after `events`. */
  const chargeOfStop = async (
    events: object[],
    seconds: number,
    error: Error = new Anthropic.APIUserAbortError()
  ): Promise<number | undefined> => {
    const reader = new AbortController();
    let now = 1000;
    const clock = vi.spyOn(performance, 'now').mockImplementation(() => now);
    const stream = () => ({
      async *[Symbol.asyncIterator]() {
        now += 10_000;
        yield* events;
        now += seconds * 1000;
        reader.abort();
        throw error;
      },
      finalMessage: () => Promise.reject(new Error('never')),
    });
    const client = { beta: { messages: { stream } } } as unknown as Anthropic;
    const held = budget();
    const asked = { ...options(client, [], held), signal: reader.signal };
    await expect(runAgent(asked)).rejects.toThrow();
    clock.mockRestore();
    expect(held.charge).toHaveBeenCalledTimes(1);
    expect(held.charge.mock.calls[0]?.[0]).toBe(asked.progress.unfinishedUsd);
    return asked.progress.unfinishedUsd;
  };
  const cached = {
    input_tokens: 200,
    cache_read_input_tokens: 50_000,
    cache_creation_input_tokens: 0,
  };
  const begun = {
    type: 'message_start',
    message: { model: MODEL, usage: { ...cached, output_tokens: 1 } },
  };
  const delta = (part: object) => ({ type: 'content_block_delta', index: 0, delta: part });

  it('charges a stop before the stream starts for the estimated input alone', async () => {
    const allOutput = costUsd(MODEL, { input_tokens: 0, output_tokens: 16_000 });
    expect(await chargeOfStop([], 2)).toBeCloseTo(firstRoundEstimate() - allOutput, 4);
  });

  it('charges a stop during hidden thinking for the reported input and the time', async () => {
    const thinking = delta({ type: 'thinking_delta', thinking: '' });
    expect(await chargeOfStop([begun, thinking], 8)).toBeCloseTo(
      costUsd(MODEL, { ...cached, output_tokens: 2000 }),
      10
    );
  });

  it.each([
    ['text', { type: 'text_delta', text: 'a'.repeat(2998) }],
    ['a tool call', { type: 'input_json_delta', partial_json: 'a'.repeat(2998) }],
    ['a summary', { type: 'thinking_delta', thinking: 'a'.repeat(2998) }],
  ])('charges a stop for %s that came faster than the time allows', async (_name, part) => {
    expect(await chargeOfStop([begun, delta(part)], 0.1)).toBeCloseTo(
      costUsd(MODEL, { ...cached, output_tokens: 1000 }),
      10
    );
  });

  it('charges a stop no less than the output that the API reported', async () => {
    const reported = { type: 'message_delta', delta: {}, usage: { output_tokens: 7000 } };
    expect(await chargeOfStop([begun, reported], 1)).toBeCloseTo(
      costUsd(MODEL, { ...cached, output_tokens: 7000 }),
      10
    );
  });

  it('charges the full estimate when the connection broke as the reader stopped', async () => {
    const broken = new Anthropic.APIConnectionError({ message: 'reset' });
    expect(await chargeOfStop([begun], 1, broken)).toBeGreaterThanOrEqual(firstRoundEstimate());
  });

  it('charges the full estimate for a stop after a fallback model took over', async () => {
    const block = { type: 'fallback', from: { model: MODEL }, to: { model: 'claude-sonnet-5-5' } };
    const fallback = { type: 'content_block_start', index: 0, content_block: block };
    expect(await chargeOfStop([begun, fallback], 1)).toBeGreaterThanOrEqual(firstRoundEstimate());
  });

  it('starts no round for a reader who left while the tools ran, and charges none', async () => {
    const { client, calls } = scripted([toolRound, answerRound]);
    const held = budget();
    const reader = new AbortController();
    const asked = options(client, [], held);
    const run: AgentOptions['run'] = (...call) => {
      reader.abort();
      return asked.run(...call);
    };
    await expect(runAgent({ ...asked, run, signal: reader.signal })).rejects.toThrow();
    expect(calls).toHaveLength(1);
    expect(held.charge).toHaveBeenCalledTimes(1);
  });

  it('makes no call for a reader who left during the reservation, and gives it back', async () => {
    const { client, calls } = scripted([answerRound]);
    const reader = new AbortController();
    const held = budget(() => (reader.abort(), true));
    const asked = { ...options(client, [], held), signal: reader.signal };
    await expect(runAgent(asked)).rejects.toThrow();
    expect(calls).toHaveLength(0);
    expect(held.charge).not.toHaveBeenCalled();
    expect(held.release).toHaveBeenCalledTimes(1);
    expect(asked.progress.unfinishedUsd).toBeUndefined();
  });

  it('does not wait for the browser of a reader who left while the round was charged', async () => {
    const { client } = scripted([
      { events: [], content: [browserCall], stopReason: 'tool_use' },
      answerRound,
    ]);
    const reader = new AbortController();
    const held = budget();
    held.charge.mockImplementationOnce(async () => reader.abort());
    const asked = { ...options(client, [], held), signal: reader.signal };
    const clientTools = new Map([['read_my_layout', layoutTool]]);
    await expect(runAgent({ ...asked, clientTools })).rejects.toThrow();
    expect(asked.progress.generations).toHaveLength(1);
  });

  it('charges nothing for a round that the API refused before it started', async () => {
    const held = budget();
    const refused = new Anthropic.APIError(
      529,
      { type: 'overloaded_error' },
      'Overloaded',
      new Headers()
    );
    await expect(runAgent(options(failing(refused), [], held))).rejects.toThrow();
    expect(held.charge).not.toHaveBeenCalled();
  });

  it('charges at least the estimate for a round that fails after the stream started', async () => {
    const started = {
      type: 'message_start',
      message: { model: MODEL, usage: { ...usage, output_tokens: 0 } },
    };
    const delta = {
      type: 'message_delta',
      delta: {},
      usage: { output_tokens: 40, input_tokens: 1500, cache_read_input_tokens: null },
    };
    const client = {
      beta: {
        messages: {
          stream: () => ({
            async *[Symbol.asyncIterator]() {
              yield* [started, delta];
              throw new Anthropic.APIConnectionError({ message: 'reset' });
            },
            finalMessage: () => Promise.reject(new Error('never')),
          }),
        },
      },
    } as unknown as Anthropic;
    const held = budget();
    await expect(runAgent(options(client, [], held))).rejects.toThrow('reset');
    expect(held.charge).toHaveBeenCalledTimes(1);
    expect(held.charge.mock.calls[0]?.[0]).toBeGreaterThanOrEqual(firstRoundEstimate());
    expect(held.release).toHaveBeenCalledTimes(1);
  });

  it('does not try a round again once the reader has seen part of it', async () => {
    // Past the held start, so the reader saw it.
    const seen = 'Layers stack bins. '.repeat(20);
    const partly: Round = {
      ...answerRound,
      events: [
        { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: seen } },
      ],
    };
    const { client, calls } = scripted([partly, answerRound]);
    const stream = client.beta.messages.stream as unknown as ReturnType<typeof vi.fn>;
    stream.mockImplementationOnce(() => ({
      async *[Symbol.asyncIterator]() {
        yield* partly.events;
        throw new Error('socket hang up');
      },
      finalMessage: () => Promise.reject(new Error('never')),
    }));
    await expect(runAgent(options(client, []))).rejects.toThrow('socket hang up');
    expect(calls).toHaveLength(0);
  });

  it('tries a round again when the reader saw only its held start', async () => {
    const partly: Round = { ...answerRound, events: answerRound.events.slice(1) };
    const { client, calls } = scripted([partly, answerRound]);
    const stream = client.beta.messages.stream as unknown as ReturnType<typeof vi.fn>;
    stream.mockImplementationOnce(() => ({
      async *[Symbol.asyncIterator]() {
        yield* partly.events;
        throw new Error('socket hang up');
      },
      finalMessage: () => Promise.reject(new Error('never')),
    }));
    const events: AgentEvent[] = [];
    await runAgent(options(client, events));
    expect(calls).toHaveLength(1);
    expect(events.flatMap((event) => (event.type === 'text' ? [event.text] : [])).join('')).toBe(
      'Layers stack bins.'
    );
  });

  it('keeps the finished rounds of an answer that fails later', async () => {
    const { client } = scripted([
      toolRound,
      new Error('first'),
      new Error('second'),
      new Error('third'),
    ]);
    const progress: AgentProgress = { generations: [], steps: [], links: [] };
    await expect(runAgent(options(client, [], budget(), progress))).rejects.toThrow('third');
    expect(progress.generations).toHaveLength(1);
    expect(progress.steps).toEqual(['Reading Layouts › Work in layers']);
  });
});

describe('withDelta', () => {
  it('keeps the cache write split of message_start, which a delta does not carry', () => {
    const split = { ephemeral_1h_input_tokens: 27_000, ephemeral_5m_input_tokens: 2_000 };
    const start: PartialUsage = {
      model: MODEL,
      input_tokens: 10,
      output_tokens: 1,
      cache_read_input_tokens: 0,
      cache_creation_input_tokens: 29_000,
      cache_creation: split,
      fallback_credit: null,
      inference_geo: null,
      iterations: null,
      output_tokens_details: null,
      server_tool_use: null,
      service_tier: null,
      speed: null,
    };
    const merged = withDelta(start, {
      input_tokens: 12,
      output_tokens: 400,
      cache_read_input_tokens: 0,
      cache_creation_input_tokens: 29_000,
      fallback_credit: null,
      iterations: null,
      output_tokens_details: null,
      server_tool_use: null,
    });
    expect(merged?.cache_creation).toEqual(split);
    expect(merged?.input_tokens).toBe(12);
    expect(costUsd(MODEL, merged ?? start)).toBeCloseTo(
      costUsd(MODEL, { ...start, input_tokens: 12 })
    );
  });
});
