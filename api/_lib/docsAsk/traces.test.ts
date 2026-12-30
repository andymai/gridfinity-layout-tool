import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  RESULT_LIMIT,
  sendAskFeedback,
  sendAskReport,
  sendAskTrace,
  sendCompactionTrace,
} from './traces.js';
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
  chat: { sent: 0, dropped: 0 },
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

  it('records the scale facts of a turn that read a photo, and no field for a turn that did not', () => {
    const photoScale = {
      kind: 'card' as const,
      box: [30, 40, 45, 50],
      mmPerPx: 25,
      capped: 1,
      wrong: true,
    };
    sendAskTrace({ ...trace, door: 'app', photo: true, photoScale });
    sendAskTrace(trace);
    const [withRead, withoutRead] = bodies
      .filter((body) => body.event === '$ai_trace')
      .map((body) => body.properties);

    expect(withRead?.docs_ask_photo_scale).toEqual(photoScale);
    expect(withoutRead).not.toHaveProperty('docs_ask_photo_scale');
  });

  it('records what the screen showed for a hinted question, and no field for one without', () => {
    sendAskTrace({ ...trace, door: 'app', onScreen: 'failedBuild' });
    sendAskTrace(trace);
    const [hinted, plain] = bodies
      .filter((body) => body.event === '$ai_trace')
      .map((body) => body.properties);

    expect(hinted?.docs_ask_on_screen).toBe('failedBuild');
    expect(plain).not.toHaveProperty('docs_ask_on_screen');
  });

  it('records the notice of a question that ended with one, and no field for one without', () => {
    sendAskTrace({ ...trace, answer: '', notice: 'tooLong' });
    sendAskTrace(trace);
    const [noticed, plain] = bodies
      .filter((body) => body.event === '$ai_trace')
      .map((body) => body.properties);

    expect(noticed?.docs_ask_notice).toBe('tooLong');
    expect(plain).not.toHaveProperty('docs_ask_notice');
  });

  it('marks a question that reached the size limit, with or without an answer, and no other', () => {
    sendAskTrace({ ...trace, sizeLimit: true });
    sendAskTrace({ ...trace, answer: '', notice: 'tooLong', sizeLimit: true });
    sendAskTrace(trace);
    const [answered, stopped, plain] = bodies
      .filter((body) => body.event === '$ai_trace')
      .map((body) => body.properties);

    expect(answered?.docs_ask_size_limit).toBe(true);
    expect(stopped?.docs_ask_size_limit).toBe(true);
    expect(plain).not.toHaveProperty('docs_ask_size_limit');
  });

  it('puts a report on the trace, apart from the notes of a thumbs down', async () => {
    const report = { kind: 'request' as const, text: 'Mark a bin as printed.' };
    await expect(sendAskReport('chat-1', 'trace-1', report)).resolves.toBe(true);
    expect(bodies.map((body) => body.event)).toEqual(['$ai_feedback']);
    expect(bodies[0]?.properties).toMatchObject({
      distinct_id: 'chat-1',
      $process_person_profile: false,
      $ai_trace_id: 'trace-1',
      $ai_session_id: 'chat-1',
      $ai_feedback_text: 'Mark a bin as printed.',
      docs_ask_report: 'request',
    });
  });

  it('puts the reason and the note of a thumbs down on the trace, and never as a second vote', () => {
    sendAskFeedback('chat-1', 'trace-1', -1, { reason: 'too_long', note: 'Too many steps.' });
    expect(bodies.map((body) => body.event)).toEqual(['$ai_metric', '$ai_feedback']);
    expect(bodies[0]?.properties).toMatchObject({
      distinct_id: 'chat-1',
      $process_person_profile: false,
      $ai_trace_id: 'trace-1',
      $ai_session_id: 'chat-1',
      $ai_metric_name: 'thumbs_reason',
      $ai_metric_value: 'too_long',
    });
    expect(bodies[1]?.properties).toMatchObject({
      distinct_id: 'chat-1',
      $process_person_profile: false,
      $ai_trace_id: 'trace-1',
      $ai_session_id: 'chat-1',
      $ai_feedback_text: 'Too many steps.',
    });
    bodies.length = 0;
    sendAskFeedback('chat-1', 'trace-1', -1, { reason: 'wrong' });
    sendAskFeedback('chat-1', 'trace-1', -1, { note: 'The bin is 3 wide.' });
    expect(bodies.map((body) => body.properties.$ai_metric_name ?? body.event)).toEqual([
      'thumbs_reason',
      '$ai_feedback',
    ]);
    bodies.length = 0;
    // A note of spaces alone reaches here as an empty note: that post is the thumb itself.
    sendAskFeedback('chat-1', 'trace-1', -1, { note: '' });
    expect(bodies.map((body) => body.properties.$ai_metric_name)).toEqual(['thumbs']);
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

  it('gives each round the results of the calls before it, as the model saw them', () => {
    const round = trace.generations[0];
    const fit = 'Drawer: 400 x 300 mm.\nWhole-unit grid: 9 x 7 units.';
    sendAskTrace({
      ...trace,
      generations: [
        {
          ...round,
          text: '',
          toolCalls: [
            {
              name: 'drawer_fit',
              input: { widthMm: 400, depthMm: 300 },
              result: { content: fit, isError: false },
            },
            {
              name: 'split_plan',
              input: {},
              result: { content: 'grid: Required', isError: true },
            },
            { name: 'read_my_layout', input: {} },
          ],
        },
        round,
      ],
    });
    const question = { role: 'user', content: 'How do layers work?' };
    expect(bodies[0]?.properties.$ai_input).toEqual([question]);
    expect(bodies[1]?.properties.$ai_input).toEqual([
      question,
      { role: 'tool', content: `drawer_fit\n${fit}` },
      { role: 'tool', content: 'split_plan (error)\ngrid: Required' },
    ]);
  });

  it('puts the results that no later round of the request read on the trace', () => {
    const round = trace.generations[0];
    const cut = {
      ...round,
      text: '',
      stopReason: 'max_tokens',
      toolCalls: [
        {
          name: 'drawer_fit',
          input: {},
          result: { content: 'Drawer: 400 x 300 mm.', isError: false },
        },
      ],
    };
    sendAskTrace({ ...trace, answer: '', generations: [cut] });
    expect(bodies[1]?.properties.$ai_output_state).toEqual({
      answer: '',
      toolResults: [{ role: 'tool', content: 'drawer_fit\nDrawer: 400 x 300 mm.' }],
    });
    bodies.length = 0;
    sendAskTrace(trace);
    expect(bodies[1]?.properties.$ai_output_state).toEqual({ answer: 'Layers stack bins.' });
  });

  it('sends a span and no trace for a request that waits for the browser', () => {
    const round = trace.generations[0];
    const waits = {
      ...round,
      text: '',
      toolCalls: [
        {
          name: 'drawer_fit',
          input: {},
          result: { content: 'Drawer: 400 x 300 mm.', isError: false },
        },
        { name: 'read_my_layout', input: { layoutId: 'share-key-1' } },
      ],
    };
    sendAskTrace({
      ...trace,
      door: 'app',
      answer: '',
      generations: [waits],
      waitsFor: ['read_my_layout'],
    });
    expect(bodies.map((body) => body.event)).toEqual(['$ai_generation', '$ai_span']);
    const span = bodies[1]?.properties ?? {};
    expect(span).toMatchObject({
      $ai_trace_id: 'trace-1',
      $ai_parent_id: 'trace-1',
      $ai_session_id: 'chat-1',
      $ai_span_name: 'browser-wait',
      $ai_input_state: { calls: ['read_my_layout'] },
      $ai_output_state: {
        toolResults: [{ role: 'tool', content: 'drawer_fit\nDrawer: 400 x 300 mm.' }],
      },
      docs_ask_door: 'app',
    });
    expect(typeof span.$ai_span_id).toBe('string');
    expect(span.$ai_span_id).not.toBe('trace-1');
    expect(span.$ai_span_id).not.toBe(round.spanId);
    expect(span).not.toHaveProperty('$ai_latency');
    expect(JSON.stringify(span)).not.toContain('share-key-1');
    expect(bodies[0]?.properties.docs_ask_door).toBe('app');
  });

  it('counts the turns that a request sent and the ones that did not verify', () => {
    sendAskTrace({ ...trace, chat: { sent: 3, dropped: 2 } });
    sendAskTrace({
      ...trace,
      door: 'app',
      chat: { sent: 1, dropped: 1 },
      waitsFor: ['read_my_layout'],
    });
    const [, finished, , waiting] = bodies;
    expect(finished?.event).toBe('$ai_trace');
    expect(finished?.properties).toMatchObject({
      docs_ask_turns_sent: 3,
      docs_ask_turns_dropped: 2,
    });
    expect(waiting?.event).toBe('$ai_span');
    expect(waiting?.properties).toMatchObject({
      docs_ask_turns_sent: 1,
      docs_ask_turns_dropped: 1,
    });
    expect(bodies[0]?.properties).not.toHaveProperty('docs_ask_turns_dropped');
  });

  it("adds the panel's facts to the span and the trace, and no fact field without them", () => {
    const client = { load: 'load-0001', shown: 3, stored: 0 };
    sendAskTrace({ ...trace, chat: { sent: 0, dropped: 0, client } });
    sendAskTrace({
      ...trace,
      chat: {
        sent: 0,
        dropped: 0,
        client: { ...client, retry: true, from: 'suggestion', starter: 'scoop' },
      },
      waitsFor: ['read_my_layout'],
    });
    const [, finished, , waiting] = bodies;
    expect(finished?.properties).toMatchObject({
      docs_ask_page_load: 'load-0001',
      docs_ask_retry: false,
      docs_ask_answers_shown: 3,
      docs_ask_answers_stored: 0,
    });
    expect(finished?.properties).not.toHaveProperty('docs_ask_from');
    expect(waiting?.properties).toMatchObject({
      docs_ask_retry: true,
      docs_ask_from: 'suggestion',
      docs_ask_starter: 'scoop',
    });
    bodies.length = 0;
    sendAskTrace(trace);
    expect(bodies.at(-1)?.properties).not.toHaveProperty('docs_ask_page_load');
    expect(bodies.at(-1)?.properties).not.toHaveProperty('docs_ask_retry');
  });

  it('records the level and the reason for a step up, and no field for a question without levels', () => {
    sendAskTrace({ ...trace, level: { on: 'standard', stepUp: 'refused' } });
    expect(bodies.at(-1)?.properties).toMatchObject({
      docs_ask_level: 'standard',
      docs_ask_step_up: 'refused',
    });
    sendAskTrace({
      ...trace,
      level: { on: 'quick' },
      chat: {
        sent: 0,
        dropped: 0,
        client: { load: 'load-0001', shown: 0, stored: 0, start: 'quick' },
      },
    });
    expect(bodies.at(-1)?.properties).toMatchObject({
      docs_ask_level: 'quick',
      docs_ask_step_up: null,
      docs_ask_level_start: 'quick',
    });
    sendAskTrace(trace);
    expect(bodies.at(-1)?.properties).not.toHaveProperty('docs_ask_level');
  });

  it('adds the totals and the lists of the earlier requests to the trace', () => {
    sendAskTrace({
      ...trace,
      earlier: {
        seconds: 3,
        costUsd: 0.25,
        steps: ['Reading your layout'],
        links: ['/bins'],
      },
    });
    expect(bodies.map((body) => body.event)).toEqual(['$ai_generation', '$ai_trace']);
    expect(bodies[1]?.properties).toMatchObject({
      $ai_trace_id: 'trace-1',
      $ai_latency: 5,
      docs_ask_cost_usd: 0.26,
      docs_ask_steps: ['Reading your layout', 'Reading Layouts › Work in layers'],
      docs_ask_pages: ['/bins', '/layouts/layers'],
      docs_ask_door: 'docs',
      $ai_input_state: { question: 'How do layers work?', page: '/layouts/layers', locale: 'en' },
      $ai_output_state: { answer: 'Layers stack bins.' },
    });
    expect(bodies[0]?.properties.docs_ask_door).toBe('docs');
  });

  it('names a page that a round read, and leaves out its text', () => {
    const round = trace.generations[0];
    const read = (result: { content: string; isError: boolean }): AskTrace['generations'] => [
      { ...round, toolCalls: [{ name: 'read_page', input: { link: '/layouts/layers' }, result }] },
      round,
    ];
    sendAskTrace({ ...trace, generations: read({ content: 'PAGE TEXT', isError: false }) });
    expect(JSON.stringify(bodies)).not.toContain('PAGE TEXT');
    expect(bodies[1]?.properties.$ai_input).toContainEqual({
      role: 'tool',
      content: 'read_page\n(the text of the page)',
    });
    bodies.length = 0;
    sendAskTrace({ ...trace, generations: read({ content: 'Unknown page.', isError: true }) });
    expect(bodies[1]?.properties.$ai_input).toContainEqual({
      role: 'tool',
      content: 'read_page (error)\nUnknown page.',
    });
  });

  it('cuts a long result', () => {
    const round = trace.generations[0];
    const long = 'x'.repeat(RESULT_LIMIT + 50);
    sendAskTrace({
      ...trace,
      generations: [
        {
          ...round,
          toolCalls: [
            { name: 'search_docs', input: {}, result: { content: long, isError: false } },
          ],
        },
        round,
      ],
    });
    expect(bodies[1]?.properties.$ai_input).toContainEqual({
      role: 'tool',
      content: `search_docs\n${'x'.repeat(RESULT_LIMIT)}\n(cut: 50 more characters)`,
    });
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

  // The card promises that nothing goes out before Send, and this trace leaves while the card waits.
  it("keeps a report's text out of the trace, in any shape that the model gives it", () => {
    const round = trace.generations[0];
    const inputs = [
      { kind: 'problem', text: 'Draft one' },
      { kind: 'Draft two', body: { text: 'Draft three' } },
      ['Draft four'],
      'Draft five',
    ];
    sendAskTrace({
      ...trace,
      door: 'app',
      waitsFor: ['send_report'],
      generations: [
        { ...round, text: '', toolCalls: inputs.map((input) => ({ name: 'send_report', input })) },
      ],
    });
    expect(bodies.map((body) => body.event)).toEqual(['$ai_generation', '$ai_span']);
    expect(JSON.stringify(bodies)).not.toContain('Draft');
    expect(bodies[0]?.properties.docs_ask_tool_calls).toEqual(inputs.map(() => 'send_report'));
  });

  it('keeps out what the model wrote beside a draft, also when the turn ends on it', () => {
    const drafting = {
      ...trace.generations[0],
      text: 'I will send: Draft one',
      toolCalls: [{ name: 'send_report', input: { kind: 'problem', text: 'Draft one' } }],
    };
    const before = { ...trace.generations[0], text: 'First answer' };
    const asked = { ...trace, door: 'app' as const, generations: [before, drafting] };
    sendAskTrace({ ...asked, waitsFor: ['send_report'] });
    sendAskTrace({ ...asked, answer: 'I will send: Draft one', error: 'truncated' });
    expect(JSON.stringify(bodies)).not.toContain('Draft one');
    expect(JSON.stringify(bodies[0])).toContain('First answer');
    expect(bodies.at(-1)?.event).toBe('$ai_trace');
  });

  it('marks the trace and each of its generations for a staff account', () => {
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
      generation: { ...generation, spare: true },
      staff: true,
    });
    expect(bodies.map((body) => body.event)).toEqual(['$ai_generation', '$ai_trace']);
    expect(bodies[0]?.properties.docs_ask_staff).toBe(true);
    expect(bodies[0]?.properties.docs_ask_spare).toBe(true);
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
