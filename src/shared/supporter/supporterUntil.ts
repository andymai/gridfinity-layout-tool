import type { useTranslation } from '@/i18n';

/** The end of a Supporter's time as a date that no line breaks inside. */
export const untilDate = (locale: string, until: number): string =>
  new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(until).replace(/\s/gu, '\u00A0');

/** Until when an account is a Supporter, as one line. The time of a member has no end to name. */
export const supporterUntil = (
  t: ReturnType<typeof useTranslation>,
  locale: string,
  until: number,
  member = false
): string =>
  member ? t('supporter.member') : t('supporter.until', { date: untilDate(locale, until) });
