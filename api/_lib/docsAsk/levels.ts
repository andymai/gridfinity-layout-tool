import { z } from 'zod';

/** Quick answers on a small model, Standard on the door's own. The names are the reader's words in the Effort menu. */
export const levelField = z.enum(['quick', 'standard']);
export type Level = z.infer<typeof levelField>;

/**
 * Why Standard took a question over from Quick: the app refused its change, it
 * wanted to change cutouts, its model declined or failed, or the reader asked
 * for more effort.
 */
const stepUpField = z.enum(['refused', 'cutouts', 'declined', 'failed', 'asked']);
export type StepUp = z.infer<typeof stepUpField>;

export const turnLevelSchema = z.object({ on: levelField, stepUp: stepUpField.optional() });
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
  /** One round on a level. Null when the level's budget refuses it. */
  readonly run: (on: Level) => Promise<T | null>;
  /** Why a finished round of Quick must run again on Standard, or null. */
  readonly gaveUp: (result: T) => StepUp | null;
  /** With none left, the turn stays on Quick. */
  readonly takeStepUp: TakeStepUp;
  /** Whether a failed round of Quick can still run on Standard. */
  readonly canRedo: (error: unknown) => boolean;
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
  if (level.on === 'standard') {
    const result = await runner.run('standard');
    if (result !== null || level.stepUp === 'asked') return { result, level };
    return { result: await runner.run('quick'), level: { on: 'quick' } };
  }
  let quick: T | null;
  try {
    quick = await runner.run('quick');
  } catch (error) {
    if (!runner.canRedo(error)) throw error;
    const result = await runner.run('standard');
    if (result === null) throw error;
    return { result, level: { on: 'standard', stepUp: 'failed' } };
  }
  if (quick === null) return { result: await runner.run('standard'), level: { on: 'standard' } };
  const stepUp = runner.gaveUp(quick);
  const giveBack = stepUp === null ? null : await runner.takeStepUp();
  if (stepUp === null || giveBack === null) return { result: quick, level };
  runner.redo(quick);
  let kept = false;
  try {
    const result = await runner.run('standard');
    if (result !== null) return { result, level: { on: 'standard', stepUp } };
    kept = true;
    await giveBack();
    return { result: quick, level };
  } finally {
    if (!kept) runner.drop(quick);
  }
}
