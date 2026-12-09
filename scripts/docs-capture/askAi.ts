import type { Page } from '@playwright/test';

export interface StandInStep {
  id: string;
  kind: 'read' | 'search' | 'check' | 'plan' | 'yours' | 'change';
  state: 'done' | 'waiting';
  label: string;
  key: string;
  vars?: Record<string, string>;
}

export interface StandInCall {
  id: string;
  name: string;
  input: object;
}

export interface StandInReply {
  text?: string;
  calls?: StandInCall[];
  steps?: StandInStep[];
  /** A plan view, which the answer shows where its text has `[[plan:handle]]`. */
  plan?: object;
  /** Tokens of the chat so far. The size meter shows from half of the budget. */
  used?: number;
}

export interface StandInRequest {
  op?: string;
  question?: string;
  page?: string;
  locale?: string;
  results?: readonly { status?: string; data?: unknown }[];
  pending?: { question?: string; page?: string };
}

type StreamEvent = readonly [name: string, data: object];

const BUDGET = 150_000;

const stream = (events: readonly StreamEvent[]): string =>
  events.map(([name, data]) => `event: ${name}\ndata: ${JSON.stringify(data)}\n\n`).join('');

function eventsOf(request: StandInRequest, reply: StandInReply): StreamEvent[] {
  const question = request.question ?? request.pending?.question ?? '';
  const tool = request.page ?? request.pending?.page ?? 'layout';
  const steps = (reply.steps ?? []).map((step): StreamEvent => ['step', { type: 'step', ...step }]);
  const start: StreamEvent = ['start', { traceId: 'docs-capture', corpus: 'docs-capture' }];
  if (reply.calls) {
    const content = reply.calls.map((call) => ({ type: 'tool_use', ...call }));
    return [
      start,
      ...steps,
      ['message', { type: 'message', content }],
      [
        'pending',
        {
          traceId: 'docs-capture',
          calls: reply.calls,
          pending: {
            question,
            page: tool,
            locale: request.locale ?? 'en',
            messages: [content],
            results: [],
            rounds: 1,
            tokens: 9000,
            issuedAt: 0,
            nonce: 'docs-capture',
            signature: 'docs-capture',
          },
        },
      ],
    ];
  }
  const text = reply.text ?? '';
  const used = reply.used ?? 21_000;
  return [
    start,
    ...steps,
    ...(reply.plan ? [['plan', { type: 'plan', plan: reply.plan }] as StreamEvent] : []),
    ['text', { type: 'text', text }],
    ['message', { type: 'message', content: [{ type: 'text', text }] }],
    [
      'done',
      {
        traceId: 'docs-capture',
        stopReason: 'end_turn',
        turn: {
          question,
          page: tool,
          locale: request.locale ?? 'en',
          ...(request.results?.length ? { results: request.results } : {}),
          v: 2,
          tokens: used,
          signature: 'docs-capture',
        },
        size: { used, budget: BUDGET, bodyLimit: 3_000_000 },
      },
    ],
  ];
}

/**
 * Answers for the Ask AI server, so a capture shows the panel with no call to
 * a model. Call it before the page loads: the app asks at its start whether
 * Ask AI is on.
 */
export async function standInForAskAi(
  page: Page,
  title: string,
  reply: (request: StandInRequest) => StandInReply | Promise<StandInReply>
): Promise<void> {
  await page.route(
    (url) => url.pathname === '/api/docs-ask',
    async (route) => {
      const request = route.request();
      if (request.method() === 'GET') {
        await route.fulfill({ json: { enabled: true, resting: false } });
        return;
      }
      const body = JSON.parse(request.postData() ?? '{}') as StandInRequest;
      if (body.op === 'feedback') {
        await route.fulfill({ status: 204, body: '' });
        return;
      }
      if (body.op === 'title') {
        await route.fulfill({ json: { title } });
        return;
      }
      await route.fulfill({
        status: 200,
        headers: { 'Content-Type': 'text/event-stream; charset=utf-8' },
        body: stream(eventsOf(body, await reply(body))),
      });
    }
  );
}

export const ASK_AI_ON = {
  'gridfinity-labs-v1': JSON.stringify({ enabledFeatures: { ask_ai: true } }),
};
