import type { AnswerLevel, AskLevel, Exchange, SessionHost } from './sessionTypes';

const isLevel = (value: unknown): value is AnswerLevel['on'] =>
  value === 'quick' || value === 'standard' || value === 'deep';

/** The level of an answer as the server tells it, or null for another shape. */
export function levelOf(value: unknown): AnswerLevel | null {
  const { on, stepUp } = (value ?? {}) as { on?: unknown; stepUp?: unknown };
  if (!isLevel(on)) return null;
  return typeof stepUp === 'string' ? { on, stepUp } : { on };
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

/** Keeps the level that an event names, and tells the host when it changed. */
export function noteLevel(
  target: Exchange,
  event: string,
  payload: Record<string, unknown>,
  leveled: SessionHost['leveled']
): void {
  if (event !== 'start' && event !== 'pending' && event !== 'done') return;
  const from = event === 'pending' ? (payload.pending as { level?: unknown } | undefined) : payload;
  const level = levelOf(from?.level);
  if (level === null) return;
  const before = target.level;
  target.level = level;
  if (before?.on === level.on && before.stepUp === level.stepUp) return;
  if (target.asked) leveled?.(target.asked, level);
}
