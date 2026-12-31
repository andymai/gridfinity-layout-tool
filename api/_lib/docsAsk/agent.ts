import Anthropic from '@anthropic-ai/sdk';
import { CLIENT_TOOLS, OVER_LIMIT_CONTENT, overClientLimit } from './clientTools.js';
import type { ClientTools } from './clientTools.js';
import type { AskCorpus } from './corpus.js';
import { accountRefused, failureDetail } from './failure.js';
import { levelRound } from './levels.js';
import type { TakeStepUp, TurnLevel } from './levels.js';
import { LAST_ROUND_NOTE, MAX_ROUNDS, feedsLastRound, stablePrompt } from './prompt.js';
import { LAST_ROUND_EXTRA_TOKENS, estimateTokens, requestTokens } from './size.js';
import { backAt, costUsd, refusedBeforeStart, stoppedCostUsd, unfinishedCostUsd } from './spend.js';
import { PLACEHOLDER_LABELS, STEP_KINDS, placeholderText, toolResult } from './tools.js';
import type { Door, StepKind, ToolName, ToolRunner } from './tools.js';
import type { Generation, NoticeCode, ToolCall } from './traces.js';
import { PROPOSE_CUTOUT_CHANGES, PROPOSE_DESIGN_CHANGES } from '../agent/index.js';
import type { PlanView } from '../agent/index.js';
import { logger } from '../logger.js';

type MessageParam = Anthropic.Beta.BetaMessageParam;
type ToolUnion = Anthropic.Beta.BetaToolUnion;
type ContentBlock = Anthropic.Beta.BetaContentBlock;
export type Effort = NonNullable<Anthropic.Beta.BetaOutputConfig['effort']>;

export const MODEL = 'claude-sonnet-5-6';
export const QUICK_MODEL = 'claude-haiku-5-5';
export const DEEP_MODEL = 'claude-opus-5-6';
/**
 * Answers a question that the model's safety classifiers decline. The API's
 * own choice for MODEL can be Sonnet 5, which takes no system message inside
 * the chat, and each question carries one. A Deep question stays on an Opus,
 * because the reader paid for one.
 */
const FALLBACK_MODELS: Readonly<Partial<Record<string, string>>> = {
  [MODEL]: 'claude-sonnet-5-5',
  [DEEP_MODEL]: 'claude-opus-5-5',
};
export const EFFORT: Effort = 'medium';
/**
 * The models with an effort of their own. Each model keeps one effort: a new
 * one starts a new messages cache, so a resume at another effort than its ask
 * writes the whole chat again.
 */
const MODEL_EFFORTS: Readonly<Partial<Record<string, Effort>>> = {
  [DEEP_MODEL]: 'high',
};

/**
 * How much of a round's text waits before it streams: text that a tool call
 * follows is the model's narration, which the reader never sees, and it is
 * seldom longer than a sentence or two.
 */
const HELD_CHARS = 280;
export const MAX_TOKENS = 16_000;
const MAX_RETRIES = 2;
const THINKING_BETA: Anthropic.Beta.AnthropicBeta = 'thinking-binding-controls-2026-08-01';
const FALLBACK_BETA: Anthropic.Beta.AnthropicBeta = 'server-side-fallback-2026-07-01';

export type AgentEvent =
  | {
      type: 'step';
      id: string;
      kind: StepKind;
      /** waiting: a browser call that the reader has yet to allow. */
      state: 'running' | 'waiting' | 'done' | 'error';
      label: string;
      /** The label as a key and values, for a panel that translates it. */
      key?: string;
      vars?: Readonly<Record<string, string>>;
    }
  | { type: 'thinking'; text: string }
  | { type: 'text'; text: string }
  /** One assistant message as the API returned it, for the panel to send back next turn. */
  | { type: 'message'; content: ContentBlock[] }
  | {
      type: 'notice';
      code: NoticeCode;
      backAt?: string;
    }
  /** A plan for the panel to draw where the answer writes its handle. */
  | { type: 'plan'; plan: PlanView }
  | { type: 'redo'; steps: string[] };
type StepEvent = Extract<AgentEvent, { type: 'step' }>;

export interface AgentOptions {
  readonly client: Anthropic;
  readonly corpus: AskCorpus;
  /** The panel that asks: it picks the stable prompt. */
  readonly door: Door;
  readonly tools: ToolUnion[];
  readonly messages: MessageParam[];
  readonly locale: string;
  readonly run: ToolRunner;
  readonly send: (event: AgentEvent) => void;
  readonly budget: RoundBudget;
  /** Another account, which pays for a round before the level's own money. */
  readonly spare?: {
    readonly client: Anthropic;
    readonly budget: RoundBudget;
    /** The same money, held at the price of Quick. */
    readonly quickBudget: RoundBudget;
    readonly failed: (error: unknown) => Promise<void>;
  };
  /**
   * Quick can answer this question too, from its own budget. `start` is the
   * level of the first round. Absent: MODEL alone answers.
   */
  readonly quick?: {
    readonly budget: RoundBudget;
    readonly start: TurnLevel;
    readonly takeStepUp: TakeStepUp;
  };
  /** Filled as rounds finish, so a failed answer still reports what it spent. */
  readonly progress: AgentProgress;
  readonly signal: AbortSignal;
  /** Deep has its own model, and the eval compares models. */
  readonly model?: string;
  /** For the eval. Absent: each model answers at its own effort. */
  readonly effort?: Effort;
  /** Tools that the reader's browser runs. A call to one ends the request until the reader answers. */
  readonly clientTools?: ClientTools;
  /** Rounds that the turn used before a resume; the cap counts across resumes. */
  readonly firstRound?: number;
  /** Browser results that the turn already holds, for its read limit. */
  readonly clientResults?: number;
  readonly changesApplied?: boolean;
  readonly sizeBudget?: number;
  /** The size that the handler counted for the request, which the first round cannot be under. */
  readonly sizeFloor?: number;
}

/**
 * The daily cap, held round by round. reserve() sets money aside before a
 * round, scaled by the round's estimated input tokens, and answers false at
 * the cap, so concurrent questions cannot all start paid rounds on one
 * reading of the spend. charge() takes each model call's cost, and release()
 * returns the reservation when the round ends.
 */
export interface RoundBudget {
  reserve(inputTokens?: number): Promise<boolean>;
  charge(usd: number): Promise<void>;
  release(): Promise<void>;
}

export interface AgentProgress {
  readonly generations: Generation[];
  readonly steps: string[];
  readonly links: string[];
  /** The level of the last round that started, for a question with `quick`. */
  level?: TurnLevel;
  /** What the budget took for calls that ended early. An estimate, so no generation holds it. */
  unfinishedUsd?: number;
  sizeLimit?: true;
}

export interface BrowserCall {
  readonly id: string;
  readonly name: string;
  readonly input: unknown;
}

export interface AgentResult {
  readonly answer: string;
  readonly steps: readonly string[];
  readonly links: readonly string[];
  readonly generations: readonly Generation[];
  readonly stopReason: string | null;
  /** The browser calls that the turn waits for, and the rounds it used, or null when it ended. */
  readonly pending: { readonly calls: readonly BrowserCall[]; readonly rounds: number } | null;
  /** The level that answered last, for a question with `quick`. */
  readonly level?: TurnLevel;
}

interface RoundResult {
  readonly message: Anthropic.Beta.BetaMessage;
  readonly costUsd: number;
  readonly firstTokenSeconds: number | null;
  readonly latencySeconds: number;
  /** The spare account paid for it. */
  readonly spare?: true;
}

function kindOf(name: string): StepKind {
  return Object.hasOwn(STEP_KINDS, name) ? STEP_KINDS[name as ToolName] : 'read';
}

function placeholderStep(
  call: { readonly id: string; readonly name: string },
  state: StepEvent['state'],
  clientTools: ClientTools = CLIENT_TOOLS
): StepEvent {
  const kind = clientTools.get(call.name)?.kind ?? kindOf(call.name);
  return {
    type: 'step',
    id: call.id,
    kind,
    state,
    label: PLACEHOLDER_LABELS[kind],
    ...placeholderText(kind),
  };
}

function textOf(content: readonly ContentBlock[]): string {
  return content.flatMap((block) => (block.type === 'text' ? [block.text] : [])).join('');
}

/** The text before a round's last tool call is narration, never the answer. */
function answerOf(content: readonly ContentBlock[]): string {
  return textOf(content.slice(content.map((block) => block.type).lastIndexOf('tool_use') + 1));
}

export function requestParams(
  corpus: AskCorpus,
  door: Door,
  tools: ToolUnion[],
  messages: MessageParam[],
  lastRound: boolean,
  model: string = MODEL,
  effort: Effort = MODEL_EFFORTS[model] ?? EFFORT
): Anthropic.Beta.MessageCreateParamsStreaming {
  const fallback = FALLBACK_MODELS[model];
  return {
    model,
    max_tokens: MAX_TOKENS,
    stream: true,
    // The API checks the list against the asked model before it runs, so each
    // model has its own, and the other models that the eval compares have none.
    // QUICK_MODEL has no server-side fallback: Standard does its round again.
    ...(model === QUICK_MODEL
      ? { betas: [THINKING_BETA] }
      : {
          betas: [THINKING_BETA, FALLBACK_BETA],
          fallbacks: fallback === undefined ? ('default' as const) : [{ model: fallback }],
        }),
    thinking: {
      type: 'adaptive',
      display: 'summarized',
      // A deploy changes the system prompt under an open chat; its old
      // thinking then drops instead of failing the request.
      block_binding: { prefix_mismatch_behavior: 'drop_block' },
    },
    output_config: { effort },
    cache_control: { type: 'ephemeral' },
    // Every reader of the door shares these blocks, and questions often come
    // more than 5 minutes apart, so they outlive the default lifetime. The
    // first block needs no breakpoint: the page map's covers it.
    system: stablePrompt(corpus, door).map((text, i) => ({
      type: 'text' as const,
      text,
      ...(i === 0 ? {} : { cache_control: { type: 'ephemeral' as const, ttl: '1h' as const } }),
    })),
    tools,
    ...(lastRound ? { tool_choice: { type: 'none' as const } } : {}),
    messages,
  };
}

export type PartialUsage = Anthropic.Beta.BetaUsage & { model: string };

// A delta's counts are running totals, input and cache included.
export function withDelta(
  partial: PartialUsage | null,
  delta: Anthropic.Beta.BetaMessageDeltaUsage
): PartialUsage | null {
  if (!partial) return null;
  return {
    ...partial,
    input_tokens: delta.input_tokens ?? partial.input_tokens,
    cache_read_input_tokens: delta.cache_read_input_tokens ?? partial.cache_read_input_tokens,
    cache_creation_input_tokens:
      delta.cache_creation_input_tokens ?? partial.cache_creation_input_tokens,
  };
}

async function streamRound(
  options: AgentOptions,
  messages: MessageParam[],
  lastRound: boolean,
  shown: { visible: boolean },
  inputTokens: number
): Promise<RoundResult> {
  const started = performance.now();
  let firstToken: number | null = null;
  // A round that fails or that the reader stops is billed too, so the spend
  // counter takes an estimate of it.
  let partial: PartialUsage | null = null;
  let outputTokens = 0;
  let arrived = '';
  let writingSince: number | null = null;
  // A second attempt has its own input and its own output limit.
  let fellBack = false;
  let charged = false;
  const sent = { textOnly: true, textLength: 0 };
  const send = (event: AgentEvent): void => {
    shown.visible = true;
    if (event.type === 'text') sent.textLength += event.text.length;
    else sent.textOnly = false;
    options.send(event);
  };
  const hold = { text: '', flowing: options.changesApplied === true };
  const release = (): void => {
    if (hold.text !== '') send({ type: 'text', text: hold.text });
    hold.text = '';
    hold.flowing = true;
  };
  const stream = options.client.beta.messages.stream(
    requestParams(
      options.corpus,
      options.door,
      options.tools,
      messages,
      lastRound,
      options.model,
      options.effort
    ),
    { signal: options.signal }
  );
  try {
    for await (const event of stream) {
      if (event.type === 'message_start') {
        partial = { ...event.message.usage, model: event.message.model };
        writingSince = performance.now();
      } else if (event.type === 'message_delta') {
        outputTokens = event.usage.output_tokens;
        partial = withDelta(partial, event.usage);
      } else if (event.type === 'content_block_start' && event.content_block.type === 'fallback') {
        fellBack = true;
      } else if (event.type === 'content_block_start' && event.content_block.type === 'tool_use') {
        // What the round said before its call is narration: it never shows.
        if (!hold.flowing) hold.text = '';
        send(placeholderStep(event.content_block, 'running', options.clientTools));
      } else if (event.type === 'content_block_delta') {
        if (event.delta.type === 'thinking_delta') {
          const { thinking } = event.delta;
          arrived += thinking;
          // An empty delta keeps the connection open while the model thinks.
          // The reader sees nothing of it, so the round can still be tried again.
          if (thinking === '') options.send({ type: 'thinking', text: '' });
          else send({ type: 'thinking', text: thinking });
        } else if (event.delta.type === 'text_delta') {
          firstToken ??= performance.now();
          arrived += event.delta.text;
          if (hold.flowing) send({ type: 'text', text: event.delta.text });
          else {
            hold.text += event.delta.text;
            if (hold.text.length >= HELD_CHARS) release();
          }
        } else if (event.delta.type === 'input_json_delta') {
          arrived += event.delta.partial_json;
        }
      }
    }
    release();
    const message = await stream.finalMessage();
    const cost = costUsd(message.model, message.usage);
    charged = true;
    await options.budget.charge(cost);
    return {
      message,
      costUsd: cost,
      firstTokenSeconds: firstToken === null ? null : (firstToken - started) / 1000,
      latencySeconds: (performance.now() - started) / 1000,
    };
  } catch (error) {
    if (!charged && !refusedBeforeStart(error, partial !== null)) {
      const counted = partial && {
        ...partial,
        output_tokens: Math.max(outputTokens, partial.output_tokens),
      };
      const model = partial?.model ?? options.model ?? MODEL;
      const arrivedTokens = estimateTokens(arrived);
      const seconds = writingSince === null ? 0 : (performance.now() - writingSince) / 1000;
      // A broken connection can meet a closed signal, so the error tells a stop.
      const stopped = error instanceof Anthropic.APIUserAbortError && !fellBack;
      const usd = stopped
        ? stoppedCostUsd(
            model,
            { inputTokens, arrivedTokens, seconds, maxTokens: MAX_TOKENS },
            counted
          )
        : unfinishedCostUsd(model, inputTokens, MAX_TOKENS, counted);
      options.progress.unfinishedUsd = (options.progress.unfinishedUsd ?? 0) + usd;
      await options.budget.charge(usd).catch(() => undefined);
    }
    const canTakeBack =
      options.changesApplied === true && !charged && sent.textOnly && sent.textLength < HELD_CHARS;
    if (shown.visible && canTakeBack && !options.signal.aborted) {
      options.send({ type: 'redo', steps: [] });
      shown.visible = false;
    }
    throw error;
  }
}

/**
 * One round, tried again after a dropped stream. Each try can be billed, so
 * each holds its own reservation; null when the cap refuses one.
 */
async function roundWithRetries(
  options: AgentOptions,
  messages: MessageParam[],
  lastRound: boolean,
  inputTokens: number,
  started: () => void,
  shown = { visible: false }
): Promise<RoundResult | null> {
  for (let attempt = 0; ; attempt++) {
    if (!(await options.budget.reserve(inputTokens))) return null;
    try {
      // The SDK makes no call for a reader who left, but the error it throws would be charged as one.
      options.signal.throwIfAborted();
      if (attempt === 0) started();
      return await streamRound(options, messages, lastRound, shown, inputTokens);
    } catch (error) {
      // A failed stream is worth another try only while the reader has seen
      // nothing of the round, or the retry would repeat what they saw. An API
      // error or the reader's own abort is not worth one.
      if (
        error instanceof Anthropic.APIError ||
        options.signal.aborted ||
        shown.visible ||
        attempt >= MAX_RETRIES
      )
        throw error;
    } finally {
      await options.budget.release();
    }
  }
}

/**
 * A round of one level on the spare account while it has money, and then on
 * the level's own. The API drops the thinking that the other account wrote,
 * without an error. Null: neither can answer, so the other level can. An error
 * of the spare account that a retry can clear goes to `missed`.
 */
async function accountRound(
  options: AgentOptions,
  messages: MessageParam[],
  lastRound: boolean,
  inputTokens: number,
  started: () => void,
  missed: { error?: Error },
  shown = { visible: false }
): Promise<RoundResult | null> {
  const { spare } = options;
  if (spare === undefined) {
    return roundWithRetries(options, messages, lastRound, inputTokens, started, shown);
  }
  const round = { begun: false };
  const begin = (): void => {
    if (!round.begun) started();
    round.begun = true;
  };
  // Not before the reader sees some of it: a failed call must leave what Quick showed.
  const send = (event: AgentEvent): void => {
    if (shown.visible) begin();
    options.send(event);
  };
  const run = async (on: AgentOptions): Promise<RoundResult | null> => {
    const later = (): void => undefined;
    const account = { ...on, send };
    const result = await roundWithRetries(account, messages, lastRound, inputTokens, later, shown);
    if (result !== null) begin();
    return result;
  };
  try {
    const result = await run({ ...options, client: spare.client, budget: spare.budget });
    if (result !== null) return { ...result, spare: true };
  } catch (error) {
    if (shown.visible || options.signal.aborted) {
      begin();
      throw error;
    }
    await spare.failed(error);
    if (error instanceof Error && !accountRefused(error)) missed.error = error;
  }
  try {
    return await run(options);
  } catch (error) {
    if (shown.visible || !accountRefused(error)) {
      begin();
      throw error;
    }
    logger.error('Ask AI key refused a call', { error: failureDetail(error) });
    return null;
  }
}

// After a mid-output fallback, the API takes back no thinking or tool call
// from before the last fallback block, so neither goes back, and a call that
// does not go back gets no result.
function echoContent(content: readonly ContentBlock[]): ContentBlock[] {
  const boundary = content.map((block) => block.type).lastIndexOf('fallback');
  if (boundary < 0) return [...content];
  return content.filter(
    (block, i) =>
      i >= boundary ||
      !(
        block.type === 'thinking' ||
        block.type === 'redacted_thinking' ||
        block.type === 'tool_use' ||
        block.type === 'server_tool_use'
      )
  );
}

/** A call that plans pockets: its own tool, or a design change that also adds or packs them. */
function changesCutouts(block: ContentBlock): boolean {
  if (block.type !== 'tool_use') return false;
  if (block.name === PROPOSE_CUTOUT_CHANGES) return true;
  if (block.name !== PROPOSE_DESIGN_CHANGES) return false;
  const input = Object(block.input) as { pockets?: unknown; pack?: unknown };
  return input.pockets !== undefined || input.pack !== undefined;
}

/** A round on the turn's level, with Standard behind Quick (`levelRound`). */
async function leveledRound(
  options: AgentOptions,
  level: TurnLevel,
  messages: MessageParam[],
  lastRound: boolean,
  size: number
): ReturnType<typeof levelRound<RoundResult>> {
  const { quick, spare } = options;
  const shown = { visible: false };
  const missed: { error?: Error } = {};
  const ran = await levelRound(level, {
    run: (next, started) => {
      const begin = (): void => {
        options.progress.level = next;
        started?.();
      };
      if (next.on === 'standard') {
        return accountRound(options, messages, lastRound, size, begin, missed);
      }
      if (quick === undefined) return Promise.resolve(null);
      const onQuick = {
        ...options,
        model: QUICK_MODEL,
        budget: quick.budget,
        ...(spare === undefined ? {} : { spare: { ...spare, budget: spare.quickBudget } }),
      };
      return accountRound(onQuick, messages, lastRound, size, begin, missed, shown);
    },
    gaveUp: ({ message }) => {
      if (message.stop_reason === 'refusal') return 'declined';
      return message.content.some(changesCutouts) ? 'cutouts' : null;
    },
    takeStepUp: () => quick?.takeStepUp() ?? Promise.resolve(null),
    // The reader saw nothing of the round, so Standard repeats nothing.
    canRedo: () => !options.signal.aborted && !shown.visible,
    redo: ({ message }) => {
      const steps = message.content.flatMap((block) =>
        block.type === 'tool_use' ? [block.id] : []
      );
      options.send({ type: 'redo', steps });
    },
    drop: (result) => options.progress.generations.push(generationOf(result)),
  });
  // Null reads as rest until tomorrow, and this error can clear sooner.
  if (ran.result === null && missed.error !== undefined) throw missed.error;
  return ran;
}

function generationOf({ message, ...round }: RoundResult): Generation {
  return {
    spanId: message.id,
    model: message.model,
    inputTokens: message.usage.input_tokens,
    outputTokens: message.usage.output_tokens,
    cacheReadTokens: message.usage.cache_read_input_tokens ?? 0,
    cacheWriteTokens: message.usage.cache_creation_input_tokens ?? 0,
    ...round,
    stopReason: message.stop_reason,
    text: textOf(message.content),
    toolCalls: message.content.flatMap((block) =>
      block.type === 'tool_use' ? [{ name: block.name, input: block.input }] : []
    ),
  };
}

export async function runAgent(options: AgentOptions): Promise<AgentResult> {
  const messages = [...options.messages];
  const { generations, steps, links } = options.progress;
  const clientTools = options.clientTools ?? CLIENT_TOOLS;
  let answer = '';
  let stopReason: string | null = null;
  let level: TurnLevel = options.quick?.start ?? { on: 'standard' };
  const leveled = (): Pick<AgentResult, 'level'> =>
    options.quick === undefined ? {} : { level: options.progress.level ?? options.quick.start };

  // What the API reported for the last round, plus the results sent after it:
  // the estimate alone can count a chat lower than the API does.
  let floor = options.sizeFloor ?? 0;
  const firstRound = options.firstRound ?? 0;
  for (let round = firstRound; round < MAX_ROUNDS; round++) {
    const measured = (): number =>
      Math.max(floor, requestTokens(options.corpus, options.door, options.tools, messages));
    let size = measured();
    const overBudget = options.sizeBudget !== undefined && size > options.sizeBudget;
    if (overBudget) {
      options.progress.sizeLimit = true;
      if (round > 0 && !feedsLastRound(round - 1)) {
        const note: MessageParam = { role: 'system', content: LAST_ROUND_NOTE };
        messages.push(note);
        floor += estimateTokens(note);
        size = measured();
      }
      if (round === 0 || size > options.sizeBudget + LAST_ROUND_EXTRA_TOKENS) {
        options.send({ type: 'notice', code: 'tooLong' });
        break;
      }
    }
    const lastRound = overBudget || round === MAX_ROUNDS - 1;
    const changesApplied = options.changesApplied === true && round === firstRound;
    const inRound = { ...options, changesApplied };
    const ran = await leveledRound(inRound, level, messages, lastRound, size);
    const { result } = ran;
    level = ran.level;
    if (result === null) {
      options.send({ type: 'notice', code: 'resting', backAt: backAt() });
      break;
    }
    // Standard can start, fail and have no money for its retry; the round of Quick then counts.
    options.progress.level = level;
    const { message } = result;
    const content = echoContent(message.content);
    const calls = content.filter(
      (block): block is Anthropic.Beta.BetaToolUseBlock => block.type === 'tool_use'
    );
    // A call dropped at a fallback never runs, but its step already showed.
    const kept = new Set(calls.map((call) => call.id));
    for (const block of message.content) {
      if (block.type === 'tool_use' && !kept.has(block.id)) {
        options.send(placeholderStep(block, 'error', options.clientTools));
      }
    }
    answer = answerOf(message.content);
    stopReason = message.stop_reason;
    const traced: ToolCall[] = calls.map((call) => ({ name: call.name, input: call.input }));
    generations.push({ ...generationOf(result), toolCalls: traced });
    options.send({ type: 'message', content: message.content });

    if (message.stop_reason === 'refusal') {
      options.send({ type: 'notice', code: 'refusal' });
      break;
    }
    // A tool input cut off at max_tokens can still parse; never run it.
    if (message.stop_reason === 'max_tokens') {
      options.send({ type: 'notice', code: 'truncated' });
      break;
    }
    if (overBudget) {
      if (answer.trim() === '') options.send({ type: 'notice', code: 'tooLong' });
      break;
    }
    if (message.stop_reason !== 'tool_use' || calls.length === 0) break;
    // Nobody sees the card of a browser call then, so the turn must not wait for its answer.
    options.signal.throwIfAborted();

    // Server calls run first. A resume runs them again from the signed
    // messages, so their results need not wait with the browser calls.
    const results = calls.map((call, index) => {
      if (clientTools.has(call.name)) return null;
      const run = options.run(call.name, call.input, options.locale);
      traced[index].result = { content: run.content, isError: run.isError };
      steps.push(run.label);
      if (run.link) links.push(run.link);
      options.send({
        type: 'step',
        id: call.id,
        kind: kindOf(call.name),
        state: run.isError ? 'error' : 'done',
        label: run.label,
        ...run.step,
      });
      if (run.plan) options.send({ type: 'plan', plan: run.plan });
      return toolResult(call.id, run);
    });
    const browser = calls.filter((call) => clientTools.has(call.name));
    const overLimit =
      browser.length > 0 && overClientLimit(options.clientResults ?? 0, browser.length);
    if (overLimit) {
      for (const call of browser) {
        const tool = clientTools.get(call.name);
        const label = tool?.label(call.input) ?? call.name;
        steps.push(label);
        options.send({
          type: 'step',
          id: call.id,
          kind: tool?.kind ?? kindOf(call.name),
          state: 'error',
          label,
          ...tool?.step,
        });
        results[calls.indexOf(call)] = toolResult(call.id, {
          isError: true,
          label,
          content: OVER_LIMIT_CONTENT,
        });
      }
    } else if (browser.length > 0) {
      for (const call of browser) {
        const tool = clientTools.get(call.name);
        if (tool === undefined) continue;
        const label = tool.label(call.input);
        steps.push(label);
        options.send({
          type: 'step',
          id: call.id,
          kind: tool.kind,
          state: 'waiting',
          label,
          ...tool.step,
        });
      }
      const pending = {
        calls: browser.map((call) => ({ id: call.id, name: call.name, input: call.input })),
        rounds: round + 1,
      };
      return { answer, steps, links, generations, stopReason, pending, ...leveled() };
    }
    messages.push({ role: 'assistant', content });
    const answered = results.filter((result) => result !== null);
    messages.push({ role: 'user', content: answered });
    if (feedsLastRound(round)) messages.push({ role: 'system', content: LAST_ROUND_NOTE });
    const used = message.usage;
    floor =
      used.input_tokens +
      (used.cache_read_input_tokens ?? 0) +
      (used.cache_creation_input_tokens ?? 0) +
      used.output_tokens +
      estimateTokens(answered);
  }
  // A round that ends on thinking alone writes no answer, and no other notice explains it.
  if (stopReason === 'end_turn' && answer.trim() === '' && !options.progress.sizeLimit) {
    options.send({ type: 'notice', code: 'unfinished' });
  }
  return { answer, steps, links, generations, stopReason, pending: null, ...leveled() };
}
