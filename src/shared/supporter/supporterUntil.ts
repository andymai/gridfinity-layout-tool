import type { useTranslation } from '@/i18n';
import { useSupporter } from './supporterStore';

/** The end of a Supporter's time as a date that no line breaks inside. */
export const untilDate = (locale: string, until: number): string =>
  new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(until).replace(/\s/gu, '\u00A0');

/**
 * Until when an account is a Supporter, as one line. The time of a member has
 * no end to name, and a Supporter by the allowance of a gift has none. The
 * store sets both with `until`, so a caller that renders for `until` has those
 * of the same answer.
 */
export function supporterUntil(
  t: ReturnType<typeof useTranslation>,
  locale: string,
  until: number
): string {
  const { member, noEnd } = useSupporter.getState();
  if (noEnd) return t('supporter.noEnd');
  return member ? t('supporter.member') : t('supporter.until', { date: untilDate(locale, until) });
}
