import { randomUUID } from 'crypto';
import type Anthropic from '@anthropic-ai/sdk';
import type { ModelTrace } from '../agent/index.js';
import { MODEL } from '../docsAsk/agent.js';
import { failureDetail } from '../docsAsk/failure.js';
import { photoTokens } from '../docsAsk/photo.js';
import type { SentPhoto } from '../docsAsk/photo.js';
import { estimateTokens } from '../docsAsk/size.js';
import { onAccounts } from '../docsAsk/spare.js';
import type { Account } from '../docsAsk/spare.js';
import { costUsd, refusedBeforeStart } from '../docsAsk/spend.js';
import { blockText } from '../docsAsk/summary.js';
import { logger } from '../logger.js';
import { TRACE_PROMPT, readAnswer } from './prompt.js';

export const TRACE_MODEL = MODEL;
// The model's thinking counts in it, beside the points of each outline.
export const TRACE_MAX_TOKENS = 12_000;
// Two accounts can each run to it inside the function's maxDuration.
export const TRACE_DEADLINE_MS = 60_000;
const ASK = 'Outline the tools in this photo.';

const promptTokens = estimateTokens([TRACE_PROMPT, ASK]);

export const traceInputTokens = (photo: Pick<SentPhoto, 'width' | 'height'>): number =>
  promptTokens + photoTokens(photo);

/** The most that one trace call can cost: its input and every output token it may write. */
export const traceCeilingUsd = (inputTokens: number): number =>
  costUsd(TRACE_MODEL, { input_tokens: inputTokens, output_tokens: TRACE_MAX_TOKENS });

/** One model call as a trace event reports it, without the photo or the reply. */
export interface TraceCall {
  readonly spanId: string;
  readonly model: string;
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly costUsd: number;
  readonly latencySeconds: number;
  readonly stopReason: string | null;
  readonly spare: boolean;
}

export type Traced =
  | { readonly ok: true; readonly trace: ModelTrace; readonly call: TraceCall }
  | {
      readonly ok: false;
      readonly reason: 'resting' | 'failed';
      /** A call that ran and was charged, but whose reply was no trace. */
      readonly call?: TraceCall;
      /** A call broke with no reply, and its ceiling was charged. */
      readonly charged?: true;
    };

export async function tracePhoto(accounts: readonly Account[], photo: SentPhoto): Promise<Traced> {
  const inputTokens = traceInputTokens(photo);
  // A property, because a `let` that a closure sets reads as never set where it is checked.
  const broke = { charged: false };
  const run = async (
    account: Account
  ): Promise<{ message: Anthropic.Message; call: TraceCall }> => {
    const started = Date.now();
    let message: Anthropic.Message;
    try {
      message = await account.client.messages.create(
        {
          model: TRACE_MODEL,
          max_tokens: TRACE_MAX_TOKENS,
          output_config: { effort: 'medium' },
          system: TRACE_PROMPT,
          messages: [
            {
              role: 'user',
              content: [
                {
                  type: 'image',
                  source: { type: 'base64', media_type: 'image/jpeg', data: photo.data },
                },
                { type: 'text', text: ASK },
              ],
            },
          ],
        },
        // The SDK's own retry would be a second call that nothing reserved.
        { timeout: TRACE_DEADLINE_MS, maxRetries: 0 }
      );
    } catch (caught) {
      // A call that ended with no answer from the API may still be billed.
      if (!refusedBeforeStart(caught, false)) {
        await account.budget.charge(traceCeilingUsd(inputTokens));
        broke.charged = true;
      }
      throw caught;
    }
    const cost = costUsd(message.model, message.usage);
    await account.budget.charge(cost);
    return {
      message,
      call: {
        spanId: randomUUID(),
        model: message.model,
        inputTokens: message.usage.input_tokens,
        outputTokens: message.usage.output_tokens,
        costUsd: cost,
        latencySeconds: (Date.now() - started) / 1000,
        stopReason: message.stop_reason,
        spare: account.failed !== undefined,
      },
    };
  };
  try {
    const ran = await onAccounts(accounts, inputTokens, run);
    if (ran === null) return { ok: false, reason: 'resting' };
    const { message, call } = ran;
    // A reply that max_tokens cut is half an outline.
    const trace =
      message.stop_reason === 'end_turn' ? readAnswer(blockText(message.content)) : null;
    if (trace !== null) return { ok: true, trace, call };
    logger.error('Photo trace unusable', { stop: message.stop_reason });
    return { ok: false, reason: 'failed', call };
  } catch (caught) {
    logger.error('Photo trace failed', { error: failureDetail(caught) });
    return { ok: false, reason: 'failed', ...(broke.charged ? { charged: true } : {}) };
  }
}
