import type { useTranslation } from '@/i18n';

/** Until when an account is a Supporter, as one line. */
export const supporterUntil = (
  t: ReturnType<typeof useTranslation>,
  locale: string,
  until: number
): string =>
  t('supporter.until', {
    // A line must not break inside the date.
    date: new Intl.DateTimeFormat(locale, { dateStyle: 'medium' })
      .format(until)
      .replace(/\s/gu, '\u00A0'),
  });
