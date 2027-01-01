import type { useTranslation } from '@/i18n';

/** The time in the reader's own zone. The server's day starts at a UTC midnight, which is a time of this day for many. */
export const restTime = (locale: string, at: number): string =>
  // A line must not break between "4:00" and "PM".
  new Intl.DateTimeFormat(locale, { timeStyle: 'short' }).format(at).replace(/\s/gu, '\u00A0');

/** Sentences as one line. Japanese and Chinese write no space between two of them. */
export const sentences = (
  locale: string,
  parts: readonly (string | false | null | undefined)[]
): string => parts.filter(Boolean).join(/^(ja|zh)\b/u.test(locale) ? '' : ' ');

/** The line that says when more comes: at the earliest of the times. Null: none of them is known. */
export function moreText(
  t: ReturnType<typeof useTranslation>,
  locale: string,
  ...times: readonly (number | null | undefined)[]
): string | null {
  const at = Math.min(...times.map((time) => time ?? Infinity));
  return Number.isFinite(at) ? t('supporter.more', { time: restTime(locale, at) }) : null;
}
