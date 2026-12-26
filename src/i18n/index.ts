/**
 * Internationalization module - public API.
 *
 * @example
 * ```tsx
 * import { useTranslation, useLocale, LocaleProvider } from '@/i18n';
 *
 * // In components:
 * const t = useTranslation();
 * <h2>{t('settings.title')}</h2>
 *
 * // For locale switching:
 * const { locale, setLocale } = useLocale();
 * ```
 */

export {
  LocaleProvider,
  preloadLocale,
  useTranslation,
  useLocale,
  useCurrentLocale,
  useFormatting,
  getStaticTranslation,
  getEnglishTranslation,
  getEnglishText,
} from './context';
export type { TFunction } from './context';
export { detectBrowserLocale } from './detection';
export { registerLiveLocale, switchLiveLocale } from './liveLocale';
export { SUPPORTED_LOCALES, isLocale } from './types';
export type { Locale, LocaleInfo, Translations, TranslationVars } from './types';
