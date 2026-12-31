import { randomUUID } from 'node:crypto';
import type {
  AskFacts,
  FeedbackDetail,
  OnScreen,
  PhotoScaleFacts,
  Report,
} from '../agent/index.js';
import { SEND_REPORT } from '../agent/index.js';
import { captureServerEvent, deliverServerEvent } from '../serverEvents.js';
import type { Level, TurnLevel } from './levels.js';

export interface ToolCall {
  readonly name: string;
  readonly input: unknown;
  /** What a server tool gave the model. A browser call has none: its result is the reader's data. */
  result?: { readonly content: string; readonly isError: boolean };
}

export interface Generation {
  readonly spanId: string;
  readonly model: string;
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly cacheReadTokens: number;
  readonly cacheWriteTokens: number;
  readonly costUsd: number;
  readonly latencySeconds: number;
  readonly firstTokenSeconds: number | null;
  readonly stopReason: string | null;
  /** The spare account paid for it. */
  readonly spare?: true;
  readonly text: string;
  /** A round's output is capped at MAX_TOKENS, so its inputs stay far below the event size limit. */
  readonly toolCalls: readonly ToolCall[];
}

export type NoticeCode = 'refusal' | 'truncated' | 'resting' | 'tooLong' | 'unfinished';

export interface AskTrace {
  readonly traceId: string;
  /** The panel that asked: the docs site or the app. */
  readonly door: 'docs' | 'app';
  readonly sessionId: string;
  readonly question: string;
  readonly page: string;
  readonly locale: string;
  readonly corpusVersion: string;
  readonly answer: string;
  readonly steps: readonly string[];
  readonly links: readonly string[];
  readonly docGap: boolean;
  readonly latencySeconds: number;
  readonly error: string | null;
  readonly notice?: NoticeCode | undefined;
  readonly sizeLimit?: true | undefined;
  readonly generations: readonly Generation[];
  /** What the daily cap took for calls that ended early: an estimate that can be more than their cost. */
  readonly unfinishedUsd?: number | undefined;
  /** The question came with a photo. The trace records only that. */
  readonly photo: boolean;
  readonly photoScale?: PhotoScaleFacts | undefined;
  readonly onScreen?: OnScreen | undefined;
  /** The level that the request ended on, for a question from a panel with levels. */
  readonly level?: TurnLevel | undefined;
  /** The credits that this request used. */
  readonly credits?: number | undefined;
  /** The asker is an account in `APP_ASSISTANT_STAFF`, whether or not staff mode is on. */
  readonly staff: boolean;
  /** The question's earlier requests, from the envelope that this request resumes. */
  readonly earlier?: EarlierRequests;
  /** The names of the browser calls that this request ended to wait for. */
  readonly waitsFor?: readonly string[];
  /** The summary and turns that this request carried, how many of them did not verify, and the panel's facts. */
  readonly chat: { readonly sent: number; readonly dropped: number; readonly client?: AskFacts };
}

export interface EarlierRequests {
  readonly seconds: number;
  readonly costUsd: number;
  readonly steps: readonly string[];
  readonly links: readonly string[];
}

// A tab's chat id is the distinct id, so events carry no person profile.
const send = captureServerEvent;

// A saved layout's id is also the key of its share link, and a trace knows the reader by a chat id alone.
// The input is the model's, not yet checked, so a read keeps no value under any key.
const ID_TOOLS = new Set(['read_my_layout', 'read_my_design']);
const ID_KEYS = new Set(['layoutId', 'designId']);

// The trace leaves while the card still asks, and only the reader's click may send the text.
const DRAFT = '(the draft of a report)';

function tracedInput(call: ToolCall): unknown {
  const { input } = call;
  if (call.name === SEND_REPORT) return DRAFT;
  if (typeof input !== 'object' || input === null || Array.isArray(input)) return input;
  const all = ID_TOOLS.has(call.name);
  return Object.fromEntries(
    Object.entries(input).map(([key, value]) => [key, all || ID_KEYS.has(key) ? 'id' : value])
  );
}

// The model can write the draft out beside its call.
const tracedText = (g: Generation | undefined, text: string): string =>
  text !== '' && g?.toolCalls.some((call) => call.name === SEND_REPORT) ? DRAFT : text;

function outputChoices(g: Generation): unknown[] {
  if (g.toolCalls.length === 0) return [{ role: 'assistant', content: g.text }];
  const text = tracedText(g, g.text);
  const calls = g.toolCalls.map((call) => ({
    type: 'function',
    function: { name: call.name, arguments: tracedInput(call) },
  }));
  return [
    {
      role: 'assistant',
      content: [...(text === '' ? [] : [{ type: 'text', text }]), ...calls],
    },
  ];
}

export const RESULT_LIMIT = 6000;

// A page's text is in the docs, and its link is in the call's input.
function resultText(call: ToolCall, result: NonNullable<ToolCall['result']>): string {
  if (call.name === 'read_page' && !result.isError) return '(the text of the page)';
  const more = result.content.length - RESULT_LIMIT;
  return more > 0
    ? `${result.content.slice(0, RESULT_LIMIT)}\n(cut: ${more} more characters)`
    : result.content;
}

function toolMessages(before: Generation | undefined): unknown[] {
  return (before?.toolCalls ?? []).flatMap((call) =>
    call.result === undefined
      ? []
      : [
          {
            role: 'tool',
            content: `${call.name}${call.result.isError ? ' (error)' : ''}\n${resultText(call, call.result)}`,
          },
        ]
  );
}

/**
 * A question is one trace over its requests. PostHog shows the input and the
 * output of a trace's earliest `$ai_trace` event, so a request that waits for
 * the browser sends a span instead, and the request that ends the question
 * sends the one `$ai_trace` event, with the totals of the whole question.
 */
export function sendAskTrace(trace: AskTrace): void {
  const shared = {
    $ai_trace_id: trace.traceId,
    $ai_session_id: trace.sessionId,
    docs_ask_staff: trace.staff,
    docs_ask_door: trace.door,
  };
  for (const [index, g] of trace.generations.entries()) {
    send('$ai_generation', trace.sessionId, {
      ...shared,
      $ai_span_id: g.spanId,
      $ai_parent_id: trace.traceId,
      $ai_provider: 'anthropic',
      $ai_model: g.model,
      $ai_stream: true,
      $ai_input: [
        { role: 'user', content: trace.question },
        ...toolMessages(trace.generations[index - 1]),
      ],
      $ai_output_choices: outputChoices(g),
      $ai_input_tokens: g.inputTokens,
      $ai_output_tokens: g.outputTokens,
      $ai_cache_read_input_tokens: g.cacheReadTokens,
      $ai_cache_creation_input_tokens: g.cacheWriteTokens,
      $ai_total_cost_usd: g.costUsd,
      $ai_cost_passthrough: true,
      $ai_latency: g.latencySeconds,
      ...(g.firstTokenSeconds === null ? {} : { $ai_time_to_first_token: g.firstTokenSeconds }),
      docs_ask_stop_reason: g.stopReason,
      ...(g.spare ? { docs_ask_spare: true } : {}),
      docs_ask_tool_calls: g.toolCalls.map((call) => call.name),
    });
  }
  // No generation of this request follows a round that waits for the browser or that ends the turn early.
  const unread = toolMessages(trace.generations.at(-1));
  // A question's first request sees a dropped turn, and it ends with a span when it waits for the browser.
  const { client } = trace.chat;
  const chat = {
    docs_ask_turns_sent: trace.chat.sent,
    docs_ask_turns_dropped: trace.chat.dropped,
    ...(trace.level === undefined
      ? {}
      : { docs_ask_level: trace.level.on, docs_ask_step_up: trace.level.stepUp ?? null }),
    ...(trace.credits ? { docs_ask_credits: trace.credits } : {}),
    ...(trace.unfinishedUsd ? { docs_ask_unfinished_usd: trace.unfinishedUsd } : {}),
    ...(client === undefined
      ? {}
      : {
          docs_ask_page_load: client.load,
          docs_ask_retry: client.retry === true,
          docs_ask_answers_shown: client.shown,
          docs_ask_answers_stored: client.stored,
          ...(client.from === undefined ? {} : { docs_ask_from: client.from }),
          ...(client.starter === undefined ? {} : { docs_ask_starter: client.starter }),
          ...(client.start === undefined ? {} : { docs_ask_level_start: client.start }),
        }),
  };
  if (trace.waitsFor !== undefined) {
    // A latency on the span would stop PostHog from summing the generations' latency.
    send('$ai_span', trace.sessionId, {
      ...shared,
      ...chat,
      $ai_parent_id: trace.traceId,
      $ai_span_id: randomUUID(),
      $ai_span_name: 'browser-wait',
      $ai_input_state: { calls: trace.waitsFor },
      $ai_output_state: { toolResults: unread },
    });
    return;
  }
  const { earlier } = trace;
  const costUsd = trace.generations.reduce((sum, g) => sum + g.costUsd, 0);
  send('$ai_trace', trace.sessionId, {
    ...shared,
    ...chat,
    $ai_span_name: 'docs-ask',
    $ai_input_state: { question: trace.question, page: trace.page, locale: trace.locale },
    $ai_output_state: {
      answer: tracedText(trace.generations.at(-1), trace.answer),
      ...(unread.length > 0 ? { toolResults: unread } : {}),
    },
    $ai_latency: (earlier?.seconds ?? 0) + trace.latencySeconds,
    $ai_is_error: trace.error !== null,
    ...(trace.error === null ? {} : { $ai_error: trace.error }),
    ...(trace.notice === undefined ? {} : { docs_ask_notice: trace.notice }),
    ...(trace.sizeLimit ? { docs_ask_size_limit: true } : {}),
    docs_ask_corpus_version: trace.corpusVersion,
    docs_ask_steps: [...(earlier?.steps ?? []), ...trace.steps],
    docs_ask_pages: [...(earlier?.links ?? []), ...trace.links],
    docs_ask_doc_gap: trace.docGap,
    docs_ask_photo: trace.photo,
    ...(trace.photoScale === undefined ? {} : { docs_ask_photo_scale: trace.photoScale }),
    ...(trace.onScreen === undefined ? {} : { docs_ask_on_screen: trace.onScreen }),
    docs_ask_cost_usd: (earlier?.costUsd ?? 0) + costUsd,
  });
}

export interface AskRefusal {
  readonly code:
    | 'resting'
    | 'dailyLimit'
    | 'noCredits'
    | 'supportersOnly'
    | 'allowanceUsed'
    | 'tooLong';
  readonly door: 'docs' | 'app';
  readonly staff: boolean;
  readonly resumed?: boolean;
  readonly level?: Level | undefined;
}

export function sendAskRefusal({ code, door, staff, resumed, level }: AskRefusal): void {
  captureServerEvent('ask_ai_refused', 'docs-ask', {
    code,
    door,
    staff,
    ...(resumed ? { resumed } : {}),
    ...(level === undefined ? {} : { level }),
  });
}

export interface CompactionTrace {
  readonly traceId: string;
  readonly door: 'docs' | 'app';
  readonly sessionId: string;
  /** The turns that the summary stands for. */
  readonly condensed: number;
  readonly generation: Generation;
  readonly staff: boolean;
}

/** That a chat was condensed, with the summary call's counts and cost, and none of its text. */
export function sendCompactionTrace(trace: CompactionTrace): void {
  const g = trace.generation;
  const shared = {
    $ai_trace_id: trace.traceId,
    $ai_session_id: trace.sessionId,
    docs_ask_staff: trace.staff,
  };
  send('$ai_generation', trace.sessionId, {
    ...shared,
    $ai_span_id: g.spanId,
    $ai_parent_id: trace.traceId,
    $ai_provider: 'anthropic',
    $ai_model: g.model,
    $ai_stream: false,
    $ai_input_tokens: g.inputTokens,
    $ai_output_tokens: g.outputTokens,
    $ai_cache_read_input_tokens: g.cacheReadTokens,
    $ai_cache_creation_input_tokens: g.cacheWriteTokens,
    $ai_total_cost_usd: g.costUsd,
    $ai_cost_passthrough: true,
    $ai_latency: g.latencySeconds,
    ...(g.spare ? { docs_ask_spare: true } : {}),
  });
  send('$ai_trace', trace.sessionId, {
    ...shared,
    $ai_span_name: 'docs-ask-compact',
    $ai_latency: g.latencySeconds,
    $ai_is_error: false,
    docs_ask_door: trace.door,
    docs_ask_condensed_turns: trace.condensed,
    docs_ask_cost_usd: g.costUsd,
  });
}

/**
 * A thumb, or the reason and the note that come after a thumbs down. Those are
 * their own events, so they never count as a second vote.
 */
export function sendAskFeedback(
  sessionId: string,
  traceId: string,
  value: 1 | -1,
  detail: FeedbackDetail = {}
): void {
  const trace = { $ai_trace_id: traceId, $ai_session_id: sessionId };
  if (!detail.reason && !detail.note) {
    send('$ai_metric', sessionId, {
      ...trace,
      $ai_metric_name: 'thumbs',
      $ai_metric_value: value,
    });
    return;
  }
  if (detail.reason) {
    send('$ai_metric', sessionId, {
      ...trace,
      $ai_metric_name: 'thumbs_reason',
      $ai_metric_value: detail.reason,
    });
  }
  if (detail.note) send('$ai_feedback', sessionId, { ...trace, $ai_feedback_text: detail.note });
}

/** `docs_ask_report` tells a report from the note of a thumbs down. Resolves true once it arrived. */
export function sendAskReport(
  sessionId: string,
  traceId: string,
  { kind, text }: Report
): Promise<boolean> {
  return deliverServerEvent('$ai_feedback', sessionId, {
    $ai_trace_id: traceId,
    $ai_session_id: sessionId,
    $ai_feedback_text: text,
    docs_ask_report: kind,
  });
}
