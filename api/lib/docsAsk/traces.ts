import { captureServerEvent } from '../serverEvents.js';

export interface ToolCall {
  readonly name: string;
  readonly input: unknown;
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
  readonly text: string;
  /** A round's output is capped at MAX_TOKENS, so its inputs stay far below the event size limit. */
  readonly toolCalls: readonly ToolCall[];
}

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
  readonly generations: readonly Generation[];
  /** The question came with a photo. The trace records only that. */
  readonly photo: boolean;
  /** The app door answered a staff account in staff mode (`APP_ASSISTANT_ENABLED=staff`). */
  readonly staff: boolean;
}

// A tab's chat id is the distinct id, so events carry no person profile.
const send = captureServerEvent;

// A saved layout's id is also the key of its share link, and a trace knows the reader by a chat id alone.
// The input is the model's, not yet checked, so a read keeps no value under any key.
const ID_TOOLS = new Set(['read_my_layout', 'read_my_design']);
const ID_KEYS = new Set(['layoutId', 'designId']);

function withoutIds(call: ToolCall): unknown {
  const { input } = call;
  if (typeof input !== 'object' || input === null || Array.isArray(input)) return input;
  const all = ID_TOOLS.has(call.name);
  return Object.fromEntries(
    Object.entries(input).map(([key, value]) => [key, all || ID_KEYS.has(key) ? 'id' : value])
  );
}

function outputChoices(g: Generation): unknown[] {
  if (g.toolCalls.length === 0) return [{ role: 'assistant', content: g.text }];
  const calls = g.toolCalls.map((call) => ({
    type: 'function',
    function: { name: call.name, arguments: withoutIds(call) },
  }));
  return [
    {
      role: 'assistant',
      content: [...(g.text === '' ? [] : [{ type: 'text', text: g.text }]), ...calls],
    },
  ];
}

export function sendAskTrace(trace: AskTrace): void {
  const shared = {
    $ai_trace_id: trace.traceId,
    $ai_session_id: trace.sessionId,
    docs_ask_staff: trace.staff,
  };
  for (const g of trace.generations) {
    send('$ai_generation', trace.sessionId, {
      ...shared,
      $ai_span_id: g.spanId,
      $ai_parent_id: trace.traceId,
      $ai_provider: 'anthropic',
      $ai_model: g.model,
      $ai_stream: true,
      $ai_input: [{ role: 'user', content: trace.question }],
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
      docs_ask_tool_calls: g.toolCalls.map((call) => call.name),
    });
  }
  send('$ai_trace', trace.sessionId, {
    ...shared,
    $ai_span_name: 'docs-ask',
    $ai_input_state: { question: trace.question, page: trace.page, locale: trace.locale },
    $ai_output_state: { answer: trace.answer },
    $ai_latency: trace.latencySeconds,
    $ai_is_error: trace.error !== null,
    ...(trace.error === null ? {} : { $ai_error: trace.error }),
    docs_ask_door: trace.door,
    docs_ask_corpus_version: trace.corpusVersion,
    docs_ask_steps: trace.steps,
    docs_ask_pages: trace.links,
    docs_ask_doc_gap: trace.docGap,
    docs_ask_photo: trace.photo,
    docs_ask_cost_usd: trace.generations.reduce((sum, g) => sum + g.costUsd, 0),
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

export function sendAskFeedback(sessionId: string, traceId: string, value: 1 | -1): void {
  send('$ai_metric', sessionId, {
    $ai_trace_id: traceId,
    $ai_session_id: sessionId,
    $ai_metric_name: 'thumbs',
    $ai_metric_value: value,
  });
}
