import { detectBrowserLocale } from './detection';
import type { Locale } from './types';

type SetLocale = (locale: Locale) => void;

let live: SetLocale | null = null;

/** Lets code outside React switch the language that `LocaleProvider` shows. Returns the unregister. */
export function registerLiveLocale(setLocale: SetLocale): () => void {
  live = setLocale;
  return () => {
    if (live === setLocale) live = null;
  };
}

/**
 * Switches the shown language as the General tab does. `setLocale` stores the
 * locale that it resolves, so write an `auto` setting to the store after this call.
 */
export function switchLiveLocale(setting: Locale | 'auto'): void {
  live?.(setting === 'auto' ? detectBrowserLocale() : setting);
}
