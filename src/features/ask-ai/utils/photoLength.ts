import { CUTOUT_CHANGE_LIMITS } from '@/agent/contract';
import { err, ok } from '@/core/result';
import type { Result } from '@/core/result';
import type { TFunction } from '@/i18n';
import { ASK_AI_QUESTION_MAX } from '@/shared/askAi/askAiEntry';
import { formatLength, formatReadout, parseTypedNumber, toMm } from '@/shared/utils/lengthUnit';
import type { LengthUnit } from '@/shared/utils/lengthUnit';

const MIN_MM = 1;
const MAX_MM = CUTOUT_CHANGE_LIMITS.SIZE_MM;

/** The typed length of a tool in mm: undefined for an empty field, null for a length that no tool has. */
export function photoLengthMm(text: string, unit: LengthUnit): number | null | undefined {
  if (text.trim() === '') return undefined;
  const mm = Number(formatLength(toMm(parseTypedNumber(text), unit), 'mm'));
  return mm >= MIN_MM && mm <= MAX_MM ? mm : null;
}

export const photoLengthRange = (
  unit: LengthUnit
): { readonly min: string; readonly max: string } => ({
  min: formatReadout(MIN_MM, unit),
  max: formatReadout(MAX_MM, unit),
});

/** What is wrong with the typed length, in the reader's language. */
export const photoLengthProblem = (
  text: string,
  { unit, symbol }: { readonly unit: LengthUnit; readonly symbol: string },
  t: TFunction
): string | null => {
  if (photoLengthMm(text, unit) !== null) return null;
  const { min, max } = photoLengthRange(unit);
  return t('askAi.photo.lengthInvalid', { min, max, unit: symbol });
};

/**
 * The question with the length that goes with its photo, or why the two cannot go, in the reader's
 * language. The error is null when the length itself is wrong, which its own field explains.
 */
export function withPhotoLength(
  question: string,
  { photo, length }: { readonly photo: unknown; readonly length: string },
  unit: LengthUnit,
  t: TFunction
): Result<string, string | null> {
  const mm = photo === null ? undefined : photoLengthMm(length, unit);
  if (mm === undefined) return ok(question);
  if (mm === null) return err(null);
  const line = `\n\n${t('askAi.photo.lengthLine', { length: String(mm) })}`;
  const asked = question.trim();
  const max = ASK_AI_QUESTION_MAX - line.length;
  return asked.length > max ? err(t('askAi.questionTooLong', { max })) : ok(asked + line);
}
