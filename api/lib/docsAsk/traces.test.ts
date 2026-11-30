import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sendAskFeedback, sendAskTrace, sendCompactionTrace } from './traces.js';
import type { AskTrace } from './traces.js';

vi.mock('@vercel/functions', () => ({ waitUntil: (promise: Promise<unknown>) => promise }));

const trace: AskTrace = {
  traceId: 'trace-1',
  door: 'docs',
  sessionId: 'chat-1',
  question: 'How do layers work?',
  page: '/layouts/layers',
  locale: 'en',
  corpusVersion: 'v1',
  answer: 'Layers stack bins.',
  steps: ['Reading Layouts › Work in layers'],
  links: ['/layouts/layers'],
  docGap: false,
  latencySeconds: 2,
  error: null,
  photo: false,
  staff: false,
  generations: [
    {
      spanId: 'msg_1',
      model: 'claude-opus-5-5',
      inputTokens: 100,
      outputTokens: 20,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
      costUsd: 0.01,
      latencySeconds: 2,
      firstTokenSeconds: 1,
      stopReason: 'end_turn',
      text: 'Layers stack bins.',
      toolCalls: [],
    },
  ],
};

describe('Ask AI traces', () => {
  const bodies: { event: string; properties: Record<string, unknown> }[] = [];

  beforeEach(() => {
    vi.stubEnv('VERCEL_ENV', 'production');
    vi.stubEnv('VITE_PUBLIC_POSTHOG_KEY', 'phc_test');
    vi.stubGlobal(
      'fetch',
      vi.fn((_url: string, init: RequestInit) => {
        bodies.push(JSON.parse(init.body as string) as (typeof bodies)[number]);
        return Promise.resolve(new Response(null));
      })
    );
  });

  afterEach(() => {
    bodies.length = 0;
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('makes no person profile, and sends the pages that the answer read', () => {
    sendAskTrace(trace);
    sendAskFeedback('chat-1', 'trace-1', 1);
    expect(bodies.map((body) => body.event)).toEqual(['$ai_generation', '$ai_trace', '$ai_metric']);
    for (const body of bodies) {
      expect(body.properties).toMatchObject({
        distinct_id: 'chat-1',
        $process_person_profile: false,
      });
    }
    expect(bodies[1]?.properties).toMatchObject({
      docs_ask_pages: ['/layouts/layers'],
      docs_ask_photo: false,
      docs_ask_staff: false,
    });
  });

  it('sends what each tool call of a round asked, beside its text', () => {
    const input = { summary: 'Add a pen bin', changes: [{ op: 'add', width: 1, depth: 3 }] };
    const round = trace.generations[0];
    sendAskTrace({
      ...trace,
      door: 'app',
      generations: [
        { ...round, text: 'Here is a bin.', toolCalls: [{ name: 'propose_changes', input }] },
        round,
      ],
    });
    expect(bodies[0]?.properties).toMatchObject({
      docs_ask_tool_calls: ['propose_changes'],
      $ai_output_choices: [
        {
          role: 'assistant',
          content: [
            { type: 'text', text: 'Here is a bin.' },
            { type: 'function', function: { name: 'propose_changes', arguments: input } },
          ],
        },
      ],
    });
    expect(bodies[1]?.properties.$ai_output_choices).toEqual([
      { role: 'assistant', content: 'Layers stack bins.' },
    ]);
  });

  it("keeps a layout's or a design's id out of a call's input", () => {
    const round = trace.generations[0];
    sendAskTrace({
      ...trace,
      door: 'app',
      generations: [
        {
          ...round,
          text: '',
          toolCalls: [
            { name: 'read_my_layout', input: { layoutId: 'share-key-1' } },
            { name: 'read_my_design', input: { designId: 'design-key-1' } },
            { name: 'read_my_layout', input: { id: 'share-key-2' } },
          ],
        },
      ],
    });
    const sent = JSON.stringify(bodies);
    expect(sent).not.toContain('share-key-1');
    expect(sent).not.toContain('design-key-1');
    expect(sent).not.toContain('share-key-2');
    expect(bodies[0]?.properties.$ai_output_choices).toEqual([
      {
        role: 'assistant',
        content: [
          { type: 'function', function: { name: 'read_my_layout', arguments: { layoutId: 'id' } } },
          { type: 'function', function: { name: 'read_my_design', arguments: { designId: 'id' } } },
          { type: 'function', function: { name: 'read_my_layout', arguments: { id: 'id' } } },
        ],
      },
    ]);
  });

  it('marks the trace and each of its generations when staff mode answered', () => {
    sendAskTrace({ ...trace, door: 'app', staff: true });
    expect(bodies.map((body) => body.event)).toEqual(['$ai_generation', '$ai_trace']);
    for (const body of bodies) expect(body.properties.docs_ask_staff).toBe(true);
  });

  it('records a compaction with its counts and cost, and none of the chat text', () => {
    const generation = { ...trace.generations[0], text: '' } as AskTrace['generations'][number];
    sendCompactionTrace({
      traceId: 't-2',
      door: 'app',
      sessionId: 'chat-1',
      condensed: 7,
      generation,
      staff: true,
    });
    expect(bodies.map((body) => body.event)).toEqual(['$ai_generation', '$ai_trace']);
    expect(bodies[0]?.properties.docs_ask_staff).toBe(true);
    expect(bodies[1]?.properties).toMatchObject({
      $ai_span_name: 'docs-ask-compact',
      docs_ask_door: 'app',
      docs_ask_condensed_turns: 7,
      docs_ask_staff: true,
    });
    const sent = JSON.stringify(bodies);
    expect(sent).not.toContain('How do layers work?');
    expect(sent).not.toContain('$ai_input"');
  });

  it('sends nothing outside production', () => {
    vi.stubEnv('VERCEL_ENV', 'preview');
    sendAskTrace(trace);
    expect(bodies).toEqual([]);
  });
});
