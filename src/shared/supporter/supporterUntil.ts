import type { useTranslation } from '@/i18n';
import { useSupporter } from './supporterStore';

type Translate = ReturnType<typeof useTranslation>;

/** The end of a Supporter's time as a date that no line breaks inside. */
const untilDate = (locale: string, until: number): string =>
  new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(until).replace(/\s/gu, '\u00A0');

/**
 * A line about a Supporter's time, by how it ends: at a `date`, or with no end
 * to name, because the time of a member has none and the allowance of a gift
 * has no time. The store sets both with `until`, so a caller with the `until`
 * of the store has those of the same answer.
 */
export function byEnd(
  t: Translate,
  locale: string,
  until: number,
  lines: { readonly date: string; readonly member: string; readonly noEnd: string }
): string {
  const { member, noEnd } = useSupporter.getState();
  if (noEnd) return t(lines.noEnd);
  return member ? t(lines.member) : t(lines.date, { date: untilDate(locale, until) });
}

/** Until when an account is a Supporter, as one line. */
export const supporterUntil = (t: Translate, locale: string, until: number): string =>
  byEnd(t, locale, until, {
    date: 'supporter.until',
    member: 'supporter.member',
    noEnd: 'supporter.noEnd',
  });
