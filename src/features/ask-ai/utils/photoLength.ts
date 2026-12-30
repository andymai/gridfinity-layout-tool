import { CUTOUT_CHANGE_LIMITS } from '@/agent/contract';
import { err, ok } from '@/core/result';
import type { Result } from '@/core/result';
import type { TFunction } from '@/i18n';
import { ASK_AI_QUESTION_MAX } from '@/shared/askAi/questionMax';
import { formatLength, formatReadout, parseTypedNumber, toMm } from '@/shared/utils/lengthUnit';
import type { LengthUnit } from '@/shared/utils/lengthUnit';

const MIN_MM = 1;
const MAX_MM = CUTOUT_CHANGE_LIMITS.SIZE_MM;

/** The length as the reader typed it, with the unit of that moment, which Settings can change later. */
export interface PhotoLength {
  readonly text: string;
  readonly unit: LengthUnit;
}

export const NO_PHOTO_LENGTH: PhotoLength = { text: '', unit: 'mm' };

/** The typed length of a tool in mm: undefined for an empty field, null for a length that no tool has. */
export function photoLengthMm({ text, unit }: PhotoLength): number | null | undefined {
  if (text.trim() === '') return undefined;
  const mm = toMm(parseTypedNumber(text), unit);
  return mm >= MIN_MM && mm <= MAX_MM ? Number(formatLength(mm, 'mm')) : null;
}

/** The length as the field shows it in the unit of now, which is also what gets checked and sent. */
export function photoLengthIn(length: PhotoLength, shown: LengthUnit): PhotoLength {
  const mm = toMm(parseTypedNumber(length.text), length.unit);
  if (length.unit === shown || !Number.isFinite(mm)) return { ...length, unit: shown };
  const fine = { text: formatLength(mm, shown), unit: shown };
  // 1 mm is 0.039 in, which is less than 1 mm. Rounded as the range is, it stays in the range.
  const leftRange = photoLengthMm(length) !== null && photoLengthMm(fine) === null;
  return leftRange ? { ...fine, text: formatReadout(mm, shown) } : fine;
}

export const photoLengthRange = (
  unit: LengthUnit
): { readonly min: string; readonly max: string } => ({
  min: formatReadout(MIN_MM, unit),
  max: formatReadout(MAX_MM, unit),
});

/** What is wrong with the typed length, in the reader's language. */
export const photoLengthProblem = (
  length: PhotoLength,
  symbol: string,
  t: TFunction
): string | null => {
  if (photoLengthMm(length) !== null) return null;
  const { min, max } = photoLengthRange(length.unit);
  return t('askAi.photo.lengthInvalid', { min, max, unit: symbol });
};

/** The reader sees the number that they typed, and Ask AI measures in mm. */
function lengthInBoth({ text, unit }: PhotoLength, mm: number, t: TFunction): string {
  const inMm = `${mm} ${t('units.symbol.mm')}`;
  if (unit === 'mm') return inMm;
  return `${parseTypedNumber(text)} ${t(`units.symbol.${unit}`)} (${inMm})`;
}

/**
 * The question with the length that goes with its photo, or why the two cannot go, in the reader's
 * language. The error is null when the length itself is wrong, which its own field explains.
 */
export function withPhotoLength(
  question: string,
  { photo, length }: { readonly photo: unknown; readonly length: PhotoLength },
  t: TFunction
): Result<string, string | null> {
  const mm = photo === null ? undefined : photoLengthMm(length);
  let line = '';
  if (typeof mm === 'number') {
    const named = lengthInBoth(length, mm, t);
    line = `\n\n${t('askAi.photo.lengthLine', { length: named })}`;
  }
  const asked = question.trim();
  const max = ASK_AI_QUESTION_MAX - line.length;
  if (asked.length > max) return err(t('askAi.questionTooLong', { max }));
  if (mm === undefined) return ok(question);
  return mm === null ? err(null) : ok(asked + line);
}
