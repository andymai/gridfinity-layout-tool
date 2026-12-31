import type { Locale } from '@/i18n';

/**
 * Ko-fi is only in English and shows US dollars, so a maker who uses the app in
 * another language reads what to expect before the first visit.
 */
const HELP_KEY = 'gridfinity-kofi-help-v1';

export function needsKofiHelp(locale: Locale): boolean {
  if (locale === 'en') return false;
  try {
    return localStorage.getItem(HELP_KEY) === null;
  } catch {
    // Without storage, the text shows before each visit.
    return true;
  }
}

/** Call when the maker goes on to Ko-fi, not when the text shows. */
export function finishKofiHelp(): void {
  try {
    localStorage.setItem(HELP_KEY, '1');
  } catch {
    // The text shows again next time.
  }
}
