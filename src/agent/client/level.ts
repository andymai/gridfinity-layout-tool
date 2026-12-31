import { leftOf } from './rest';
import type { AnswerLevel, AskLevel, Exchange, SessionHost } from './sessionTypes';

const isLevel = (value: unknown): value is AnswerLevel['on'] =>
  value === 'quick' || value === 'standard' || value === 'deep';

/** The level of an answer as the server tells it, or null for another shape. */
export function levelOf(value: unknown): AnswerLevel | null {
  const { on, stepUp, lowered } = (value ?? {}) as Record<string, unknown>;
  if (!isLevel(on)) return null;
  const { from, until } = (typeof lowered === 'object' && lowered !== null ? lowered : {}) as {
    from?: unknown;
    until?: unknown;
  };
  const timed = typeof until === 'string' && Number.isFinite(Date.parse(until));
  return {
    on,
    ...(typeof stepUp === 'string' ? { stepUp } : {}),
    ...(from === 'deep' ? { lowered: { from, ...(timed ? { until } : {}) } } : {}),
  };
}

/** The level fields of an ask request. */
export const levelFields = (asked: AskLevel | undefined): Record<string, unknown> =>
  asked === undefined
    ? {}
    : {
        level: asked.level,
        ...(asked.stepUp === true ? { stepUp: true } : {}),
        ...(asked.credits === undefined ? {} : { credits: asked.credits }),
      };

/**
 * Keeps the level that an event names and the credits of its answer, and tells the host when the
 * level changed and what the reader has left.
 */
export function noteLevel(
  target: Exchange,
  event: string,
  payload: Record<string, unknown>,
  host: Pick<SessionHost, 'leveled' | 'counted'>
): void {
  if (event !== 'start' && event !== 'pending' && event !== 'done') return;
  const left = leftOf(payload.left);
  if (left !== null) host.counted?.(left);
  if (event === 'done' && typeof payload.paid === 'number') target.paid = payload.paid;
  const from = event === 'pending' ? (payload.pending as { level?: unknown } | undefined) : payload;
  const level = levelOf(from?.level);
  if (level === null) return;
  const before = target.level;
  target.level = level;
  if (before?.on === level.on && before.stepUp === level.stepUp) return;
  if (target.asked) host.leveled?.(target.asked, level);
}

/** Keeps what the server says of the credits of an answer that got a thumbs down. */
export async function noteCreditsBack(
  target: Exchange,
  response: Response,
  changed: () => void
): Promise<Response> {
  if (response.status !== 200) return response;
  const { credits } = (await response.json().catch(() => ({}))) as { credits?: unknown };
  if (typeof credits === 'number') target.creditsBack = credits;
  changed();
  return response;
}
