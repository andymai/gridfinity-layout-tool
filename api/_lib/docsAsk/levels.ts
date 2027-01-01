import { z } from 'zod';

/**
 * Quick answers on a small model, Standard on the door's own, and Deep on a
 * larger one, for credits only. Makers see the level `standard` as "Medium" in the
 * Effort menu.
 */
export const levelField = z.enum(['quick', 'standard', 'deep']);
export type Level = z.infer<typeof levelField>;
/** The levels that each asker has some free questions on. */
export type FreeLevel = Exclude<Level, 'deep'>;

/**
 * Why Standard took a question over from Quick: the app refused its change, it
 * wanted to change cutouts, its model declined or failed, or the reader asked
 * for more effort.
 */
const stepUpField = z.enum(['refused', 'cutouts', 'declined', 'failed', 'asked']);
export type StepUp = z.infer<typeof stepUpField>;

/**
 * A Deep question that a lower level answers, because the allowance of the
 * Supporter held too little. `until`: when its refill covers Deep. Absent: no
 * refill comes.
 */
const loweredField = z.object({ from: z.literal('deep'), until: z.iso.datetime().optional() });

export const turnLevelSchema = z.object({
  on: levelField,
  stepUp: stepUpField.optional(),
  lowered: loweredField.optional(),
});

/**
 * The fact that a turn went lower, for a level that a later round or request
 * names anew. A round with Quick off names none, and the turn's own level then
 * carries the fact.
 */
export const keepLowered = (
  level: TurnLevel | undefined,
  from: TurnLevel | undefined
): TurnLevel | undefined => {
  if (from?.lowered === undefined) return level;
  return level === undefined ? from : { ...level, lowered: from.lowered };
};
export type TurnLevel = z.infer<typeof turnLevelSchema>;

/** The percent of new chats that start on Quick. Null: Quick is off, and no request can use it. */
export function quickShare(): number | null {
  const value = process.env.ASK_AI_QUICK_SHARE?.trim();
  if (!value) return null;
  const share = Number(value);
  return Number.isInteger(share) && share >= 0 && share <= 100 ? share : null;
}

/** Counts a step up, and resolves with what gives it back. Null: the asker has none left today. */
export type TakeStepUp = () => Promise<(() => Promise<void>) | null>;

interface Round<T> {
  readonly result: T | null;
  readonly level: TurnLevel;
}

export interface LevelRunner<T> {
  /**
   * One round on a level. Null when the level's budget refuses it. `started`
   * runs when the budget takes the round, before its first event.
   */
  readonly run: (level: TurnLevel, started?: () => void) => Promise<T | null>;
  /** Why a finished round of Quick must run again on Standard, or null. */
  readonly gaveUp: (result: T) => StepUp | null;
  /** With none left, the turn stays on Quick. */
  readonly takeStepUp: TakeStepUp;
  /** Whether a failed round of Quick can still run on Standard. */
  readonly canRedo: () => boolean;
  /** Standard now tries a round that Quick finished. */
  readonly redo: (result: T) => void;
  /** Nothing of a finished round of Quick goes on, but it was billed. Runs also when Standard then fails. */
  readonly drop: (result: T) => void;
}

/**
 * Runs one round on the turn's level. Standard does a round again that Quick
 * gave up on, and the turn stays there. A level with no money left hands the
 * round to the other one, so a question ends early only when both are empty.
 * One that the reader moved to Standard ends there: Quick answered it before.
 */
export async function levelRound<T>(level: TurnLevel, runner: LevelRunner<T>): Promise<Round<T>> {
  const on = async (next: TurnLevel, started?: () => void): Promise<Round<T>> => ({
    result: await runner.run(next, started),
    level: next,
  });
  if (level.on === 'standard') {
    const ran = await on(level);
    return ran.result !== null || level.stepUp === 'asked' ? ran : on({ on: 'quick' });
  }
  let quick: T | null;
  try {
    quick = await runner.run(level);
  } catch (error) {
    if (!runner.canRedo()) throw error;
    const ran = await on({ on: 'standard', stepUp: 'failed' });
    if (ran.result === null) throw error;
    return ran;
  }
  if (quick === null) return on({ on: 'standard' });
  const stepUp = runner.gaveUp(quick);
  const giveBack = stepUp === null ? null : await runner.takeStepUp();
  if (stepUp === null || giveBack === null) return { result: quick, level };
  const finished = quick;
  let kept = false;
  try {
    // Not sooner: without money for Standard, the reader keeps what Quick showed.
    const ran = await on({ on: 'standard', stepUp }, () => runner.redo(finished));
    if (ran.result !== null) return ran;
    kept = true;
    await giveBack();
    return { result: quick, level };
  } finally {
    if (!kept) runner.drop(quick);
  }
}
