import { CUTOUT_CHANGE_LIMITS } from '@/agent/contract';
import { err, ok } from '@/core/result';
import type { Result } from '@/core/result';
import type { TFunction } from '@/i18n';
import { ASK_AI_QUESTION_MAX } from '@/shared/askAi/questionMax';
import { parseTypedNumber } from '@/shared/utils/lengthUnit';

const MIN_MM = 1;
const MAX_MM = CUTOUT_CHANGE_LIMITS.SIZE_MM;

/** The typed length of a tool in mm: undefined for an empty field, null for a length that no tool has. */
export function photoLengthMm(text: string): number | null | undefined {
  if (text.trim() === '') return undefined;
  const mm = parseTypedNumber(text);
  return mm >= MIN_MM && mm <= MAX_MM ? mm : null;
}

/** What is wrong with the typed length, in the reader's language. */
export const photoLengthProblem = (text: string, t: TFunction): string | null =>
  photoLengthMm(text) === null
    ? t('askAi.photo.lengthInvalid', { min: MIN_MM, max: MAX_MM })
    : null;

/**
 * The question with the length that goes with its photo, or why the two cannot go, in the reader's
 * language. The error is null when the length itself is wrong, which its own field explains.
 */
export function withPhotoLength(
  question: string,
  { photo, length }: { readonly photo: unknown; readonly length: string },
  t: TFunction
): Result<string, string | null> {
  const mm = photo === null ? undefined : photoLengthMm(length);
  const line =
    typeof mm === 'number' ? `\n\n${t('askAi.photo.lengthLine', { length: String(mm) })}` : '';
  const asked = question.trim();
  const max = ASK_AI_QUESTION_MAX - line.length;
  if (asked.length > max) return err(t('askAi.questionTooLong', { max }));
  if (mm === undefined) return ok(question);
  return mm === null ? err(null) : ok(asked + line);
}
