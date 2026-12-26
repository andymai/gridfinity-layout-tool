/**
 * Locale context and translation hook.
 *
 * Provides the translation function `t()` to all components via React context.
 * Each locale, English included, is its own chunk. {@link preloadLocale} loads
 * the first one before React mounts, and LocaleProvider loads the others on
 * demand.
 *
 * @example
 * ```tsx
 * function MyComponent() {
 *   const t = useTranslation();
 *   return <h2>{t('settings.title')}</h2>;
 * }
 *
 * // With interpolation:
 * t('layers.binCount', { count: 5 }); // "5 bins"
 *
 * // A numeric `count` picks the plural form (`key_one`, `key_few`, ...):
 * t('layers.binCount', { count: 1 }); // "1 bin"
 * ```
 */

/* oxlint-disable react-refresh/only-export-components -- the hooks stay with LocaleProvider */
// Hooks are intentionally co-located with LocaleProvider for cohesion.
// Fast Refresh still works; this just skips component-level HMR for hooks.

import {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
  useRef,
  useMemo,
} from 'react';
import type { ReactNode } from 'react';
import type { Locale, Translations, TranslationVars } from './types';
import { interpolate } from './interpolate';
import { registerLiveLocale } from './liveLocale';
import { lookupPlural, pluralCount } from './plural';

const fallback: Translations = {
  // A drawer link stores its layout name once the first locale load settles,
  // including a failed one, so these must resolve without any locale.
  'layout.drawerLinkName': 'Drawer {width} × {depth} mm',
  'toast.drawerLinkOpened': 'Layout sized to your drawer: a {width} × {depth} grid',
  'toast.drawerLinkInvalid': "That drawer link has a size the planner can't open",
  'toast.layoutCreateFailed': 'Failed to create layout',
  // A duplicate or an import stores its name, so a failed locale load must not
  // save the raw key in place of the layout name.
  'layouts.copyName': '{name} (copy)',
  'layouts.importedName': '{name} (imported)',
  'errorBoundary.heading': 'Something went wrong',
  'errorBoundary.description': 'The app encountered an unexpected error. Your layout data is safe.',
  'errorBoundary.panelDescription':
    'This panel ran into an error. The rest of the app still works.',
  'errorBoundary.hint':
    'Try again or refresh the page. You can download a backup of your layouts to keep them safe.',
  'errorBoundary.tryAgain': 'Try again',
  'errorBoundary.undoLastChange': 'Undo last change',
  'errorBoundary.downloadBackup': 'Download backup',
  'errorBoundary.backupDone': 'Backup downloaded.',
  'errorBoundary.backupError': "Couldn't create a backup. Try refreshing the page.",
  'pwaUpdate.reload': 'Reload',
  'common.loading': 'Loading...',
  'seo.title': 'Gridfinity Planner & Layout Tool — Free Online Drawer Organizer',
  'seo.description':
    'Plan drawer layouts and generate custom bins and baseplates to the official Gridfinity spec. 3D preview, STL/STEP/3MF export. Free, no account.',
  'seo.h1': 'Gridfinity Planner & Layout Tool',
  'seo.designer.title': 'Gridfinity Bin Designer — Free Custom Bin Builder',
  'seo.designer.description':
    'Design Gridfinity bins in your browser with a real-time 3D preview. Set dimensions and compartments. Export STL, STEP, or 3MF. Free, no account.',
  'seo.baseplate.title': 'Gridfinity Baseplate Maker — Free Custom Baseplate Builder',
  'seo.baseplate.description':
    'Build Gridfinity baseplates in-browser. Set grid size and magnet holes. Auto-split for print beds. Export STL, STEP, or 3MF. Free, no account.',
};

/**
 * Map of locale codes to Open Graph locale format.
 * OG uses underscore format (e.g., en_US, de_DE).
 */
const OG_LOCALE_MAP: Record<Locale, string> = {
  en: 'en_US',
  de: 'de_DE',
  nl: 'nl_NL',
  es: 'es_ES',
  fr: 'fr_FR',
  it: 'it_IT',
  'pt-BR': 'pt_BR',
  nb: 'nb_NO',
  uk: 'uk_UA',
  sv: 'sv_SE',
  ja: 'ja_JP',
  pl: 'pl_PL',
  'zh-CN': 'zh_CN',
  cs: 'cs_CZ',
  ko: 'ko_KR',
  ka: 'ka_GE',
};

/** Translation function signature */
export type TFunction = (key: string, vars?: TranslationVars) => string;

interface LocaleContextValue {
  /** Current active locale */
  locale: Locale;
  /** Change the active locale (triggers async load for non-English) */
  setLocale: (locale: Locale) => void;
  /** Translation function */
  t: TFunction;
  /** Whether a locale is currently being loaded */
  isLoading: boolean;
  /**
   * Whether the first locale load has settled. Until then `t` answers from a
   * small fallback map and returns most keys verbatim, so text that outlives
   * the moment (a saved name, a toast) must wait for this.
   */
  isReady: boolean;
}

const LocaleContext = createContext<LocaleContextValue | null>(null);

/**
 * Static translation lookup for use outside React context. Follows the
 * locale the provider has loaded, and English until it has one.
 *
 * @example
 * ```tsx
 * import { getStaticTranslation } from '@/i18n';
 * const heading = getStaticTranslation('error.heading');
 * ```
 */
export function getStaticTranslation(key: string, vars?: TranslationVars): string {
  const count = pluralCount(vars?.count);
  const plural =
    count !== undefined
      ? ((_active && lookupPlural(_active, _activeLocale, key, count)) ??
        (_loadedEn && lookupPlural(_loadedEn, 'en', key, count)))
      : undefined;
  const template =
    plural ??
    (_active && lookupKey(_active, key)) ??
    _loadedEn?.[key] ??
    lookupKey(fallback, key) ??
    // A plural family called without a usable count still reads as a sentence.
    (_active && lookupKey(_active, `${key}_other`)) ??
    _loadedEn?.[`${key}_other`] ??
    key;
  return interpolate(template, vars);
}

/** A key's English text, once English has loaded; undefined before or for an unknown key. */
export function getEnglishTranslation(key: string): string | undefined {
  return _loadedEn ? lookupKey(_loadedEn, key) : undefined;
}

/** {@link getStaticTranslation} in English whatever the locale, for text that the model reads. */
export const getEnglishText: TFunction = (key, vars) => {
  const count = pluralCount(vars?.count);
  const template =
    (_loadedEn &&
      ((count !== undefined ? lookupPlural(_loadedEn, 'en', key, count) : undefined) ??
        lookupKey(_loadedEn, key) ??
        lookupKey(_loadedEn, `${key}_other`))) ??
    key;
  return interpolate(template, vars);
};

/**
 * Cache for the full English translations (loaded lazily).
 * Used by getStaticTranslation and as fallback in t().
 */
let _loadedEn: Translations | null = null;

/** @internal Test-only: seed the English translation cache */
export function _setLoadedEn(translations: Translations | null): void {
  _loadedEn = translations;
}

/** The loaded locale's translations, for lookups outside React. */
let _active: Translations | null = null;
let _activeLocale: Locale = 'en';

/** @internal Test-only: forget the loaded locale */
export function _resetActiveTranslations(): void {
  _active = null;
  _activeLocale = 'en';
}

/**
 * Look up a key in a translations map, returning undefined when absent.
 * Needed because Record<string, string> tells TS every key exists,
 * but at runtime a locale file may not contain every possible key.
 */
function lookupKey(map: Translations, key: string): string | undefined {
  return key in map ? map[key] : undefined;
}

function isTranslations(value: unknown): value is Translations {
  return typeof value === 'object' && value !== null;
}

/** Vite makes one chunk of each locale. */
const localeLoaders: Record<Locale, () => Promise<{ default: Translations }>> = {
  en: () => import('./locales/en.json'),
  de: () => import('./locales/de.json'),
  nl: () => import('./locales/nl.json'),
  es: () => import('./locales/es.json'),
  'pt-BR': () => import('./locales/pt-BR.json'),
  fr: () => import('./locales/fr.json'),
  it: () => import('./locales/it.json'),
  nb: () => import('./locales/nb.json'),
  uk: () => import('./locales/uk.json'),
  sv: () => import('./locales/sv.json'),
  ja: () => import('./locales/ja.json'),
  pl: () => import('./locales/pl.json'),
  'zh-CN': () => import('./locales/zh-CN.json'),
  cs: () => import('./locales/cs.json'),
  ko: () => import('./locales/ko.json'),
  ka: () => import('./locales/ka.json'),
};

/** A locale's strings. Loads English too, for the keys that the locale does not have. */
async function loadStrings(target: Locale): Promise<Translations> {
  const [module, enModule] = await Promise.all([
    localeLoaders[target](),
    _loadedEn ? Promise.resolve(null) : localeLoaders.en(),
  ]);
  if (enModule && isTranslations(enModule.default)) {
    _loadedEn = enModule.default;
  }
  if (!isTranslations(module.default)) {
    throw new Error(`Locale ${target} has no strings`);
  }
  return module.default;
}

/** The longest time that the first paint waits for its text. */
export const PRELOAD_LIMIT_MS = 3000;

/**
 * Loads the first locale before React mounts, so that no render shows raw keys.
 * It never rejects. After a failure, or after {@link PRELOAD_LIMIT_MS}, the app
 * mounts without the strings and LocaleProvider loads them itself.
 */
export async function preloadLocale(locale: Locale): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), PRELOAD_LIMIT_MS);
  });
  // The race drops strings that come after the limit: by then LocaleProvider
  // owns `_active`, and the user can have picked another language.
  const strings = await Promise.race([loadStrings(locale).catch(() => null), limit]);
  clearTimeout(timer);
  if (!strings) return;
  _active = strings;
  _activeLocale = locale;
}

interface LoadedStrings {
  readonly locale: Locale;
  readonly strings: Translations;
}

function activeStrings(locale: Locale): LoadedStrings | null {
  return _active && _activeLocale === locale ? { locale, strings: _active } : null;
}

interface LocaleProviderProps {
  children: ReactNode;
  /** Initial locale (from settings or detection) */
  initialLocale: Locale;
  /** Callback when locale changes (to persist preference) */
  onLocaleChange?: (locale: Locale) => void;
}

export function LocaleProvider({ children, initialLocale, onLocaleChange }: LocaleProviderProps) {
  const [locale, setLocaleState] = useState<Locale>(initialLocale);
  const [preloaded] = useState(() => activeStrings(initialLocale));
  // The strings and the locale they belong to change together, so plural rules
  // always match the strings they pick from.
  const [loaded, setLoaded] = useState<LoadedStrings>(
    preloaded ?? { locale: 'en', strings: fallback }
  );
  // Start with isLoading=false so the first render shows children immediately
  // (avoids a fullscreen spinner that causes CLS). Without preloaded strings the
  // initial locale load happens in the background, on fallback translations.
  const [isLoading, setIsLoading] = useState(false);
  const latestLocaleRef = useRef<Locale>(initialLocale);
  // Track whether the initial locale has loaded (suppresses loading spinner
  // for the first mount — only explicit locale switches show the spinner).
  // Uses state (not ref) because it's read during render for conditional UI.
  const [hasLoadedInitial, setHasLoadedInitial] = useState(preloaded !== null);

  const loadLocale = useCallback(async (target: Locale, isInitial = false) => {
    latestLocaleRef.current = target;

    // Only show loading spinner for explicit locale switches, not the initial load.
    // The initial load renders children with fallback translations to avoid CLS.
    if (!isInitial) {
      setIsLoading(true);
    }
    try {
      const strings = await loadStrings(target);
      if (latestLocaleRef.current === target) {
        _active = strings;
        _activeLocale = target;
        setLoaded({ locale: target, strings });
        setIsLoading(false);
        setHasLoadedInitial(true);
      }
    } catch {
      // Fall back to English (or fallback) on load failure
      if (latestLocaleRef.current === target) {
        _active = null;
        _activeLocale = 'en';
        setLoaded({ locale: 'en', strings: _loadedEn ?? fallback });
        setIsLoading(false);
        setHasLoadedInitial(true);
      }
    }
  }, []);

  // Load the initial locale on mount, unless preloadLocale has done it
  useEffect(() => {
    if (preloaded?.locale === initialLocale) return;
    // Schedule for next microtask to avoid sync setState during effect
    // (React Compiler flags sync state updates in effects as problematic)
    void Promise.resolve().then(() => loadLocale(initialLocale, true));
  }, [initialLocale, loadLocale, preloaded]);

  const setLocale = useCallback(
    (newLocale: Locale) => {
      setLocaleState(newLocale);
      void loadLocale(newLocale);
      onLocaleChange?.(newLocale);
    },
    [loadLocale, onLocaleChange]
  );

  useEffect(() => registerLiveLocale(setLocale), [setLocale]);

  // Sync locale-specific document attributes when locale changes.
  // Title / description / og:title / og:description / twitter:title /
  // twitter:description are owned by App's route-aware effect — they vary by
  // route too, so a single owner avoids the parent/child useEffect ordering
  // race (children fire first, parent overwrites) that would otherwise leave
  // /designer and /baseplate stuck on the homepage title after a locale flip.
  useEffect(() => {
    if (isLoading || typeof document === 'undefined') return;

    document.documentElement.lang = locale;
    document
      .querySelector('meta[property="og:locale"]')
      ?.setAttribute('content', OG_LOCALE_MAP[locale]);
  }, [locale, isLoading]);

  const t: TFunction = useCallback(
    (key: string, vars?: TranslationVars): string => {
      const strings: Translations = isTranslations(loaded.strings)
        ? loaded.strings
        : (_loadedEn ?? fallback);
      const count = pluralCount(vars?.count);
      const plural =
        count !== undefined
          ? (lookupPlural(strings, loaded.locale, key, count) ??
            (_loadedEn && lookupPlural(_loadedEn, 'en', key, count)))
          : undefined;
      // Try current locale, fall back to English, then a plural family's
      // _other form (called without a usable count), then show the key.
      const template =
        plural ||
        strings[key] ||
        _loadedEn?.[key] ||
        strings[`${key}_other`] ||
        _loadedEn?.[`${key}_other`] ||
        key;
      return interpolate(template, vars);
    },
    [loaded]
  );

  const value = useMemo<LocaleContextValue>(
    () => ({ locale, setLocale, t, isLoading, isReady: hasLoadedInitial }),
    [locale, setLocale, t, isLoading, hasLoadedInitial]
  );

  // Show minimal loading state only during explicit locale switches (not initial load).
  // The initial load renders children with fallback translations to avoid CLS.
  if (isLoading && hasLoadedInitial) {
    return (
      <LocaleContext.Provider value={value}>
        <div className="h-screen flex items-center justify-center bg-surface">
          <div
            className="w-6 h-6 border-2 border-accent border-t-transparent rounded-full animate-spin motion-reduce:animate-none"
            role="status"
            aria-label={t('common.loading')}
          />
        </div>
      </LocaleContext.Provider>
    );
  }

  return <LocaleContext.Provider value={value}>{children}</LocaleContext.Provider>;
}

/**
 * Hook to access the translation function.
 * Returns just `t` for the common case of translating strings.
 *
 * @example
 * ```tsx
 * const t = useTranslation();
 * return <span>{t('common.save')}</span>;
 * ```
 */
export function useTranslation(): TFunction {
  const context = useContext(LocaleContext);
  if (!context) {
    // Degrade gracefully during transitions (navigation, HMR) rather than
    // crashing. Returns English strings via the static lookup; components
    // will re-render with the real `t` once the provider is available.
    return getStaticTranslation;
  }
  return context.t;
}

/**
 * Hook to access full locale context (locale, setLocale, loading state).
 * Use this in the language selector UI.
 *
 * @example
 * ```tsx
 * const { locale, setLocale, isLoading } = useLocale();
 * ```
 */
export function useLocale() {
  const context = useContext(LocaleContext);
  if (!context) {
    throw new Error('useLocale must be used within a LocaleProvider');
  }
  return context;
}

/**
 * Current locale code, degrading to 'en' when there's no provider (mirrors
 * `useTranslation`) — safe for components rendered outside a LocaleProvider,
 * e.g. in isolation tests.
 */
export function useCurrentLocale(): Locale {
  return useContext(LocaleContext)?.locale ?? 'en';
}

/**
 * Hook to access locale-aware formatting functions.
 * Uses the app's current locale for consistent formatting.
 *
 * @example
 * ```tsx
 * const { formatDate, formatRelativeDate, formatNumber } = useFormatting();
 * return <span>Updated: {formatRelativeDate(lastModified)}</span>;
 * ```
 */
export function useFormatting() {
  const context = useContext(LocaleContext);
  if (!context) {
    throw new Error('useFormatting must be used within a LocaleProvider');
  }
  const { locale, t } = context;

  /** Format a date using the app's locale */
  const formatDate = useCallback(
    (date: Date | string | number, options?: Intl.DateTimeFormatOptions) => {
      const d = typeof date === 'string' || typeof date === 'number' ? new Date(date) : date;
      return d.toLocaleDateString(locale, options);
    },
    [locale]
  );

  /**
   * Format a date as a relative time string.
   * @param options - Formatting options
   * @param options.shortFormat - Use short format (Xd) vs long format (X days ago)
   * @param options.includeTime - Include minutes/hours for recent times (default: false)
   */
  const formatRelativeDate = useCallback(
    (
      date: Date | string | number,
      shortFormat: boolean | { shortFormat?: boolean; includeTime?: boolean } = true
    ) => {
      const d = typeof date === 'string' || typeof date === 'number' ? new Date(date) : date;
      const now = new Date();
      const diffMs = now.getTime() - d.getTime();

      // Parse options
      const opts =
        typeof shortFormat === 'boolean'
          ? { shortFormat, includeTime: false }
          : {
              shortFormat: shortFormat.shortFormat ?? true,
              includeTime: shortFormat.includeTime ?? false,
            };

      // If includeTime is true, show minutes/hours for recent times
      if (opts.includeTime) {
        const diffMinutes = Math.floor(diffMs / 60000);
        if (diffMinutes < 1) return t('snapshots.justNow');
        if (diffMinutes < 60) return t('date.minutesAgo', { minutes: diffMinutes });

        const diffHours = Math.floor(diffMinutes / 60);
        if (diffHours < 24) return t('date.hoursAgo', { hours: diffHours });
      }

      const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));
      if (diffDays === 0) return t('date.today');
      if (diffDays === 1) return t('date.yesterday');
      if (diffDays < 7) {
        return opts.shortFormat
          ? t('date.daysAgo', { days: diffDays })
          : t('date.daysAgoLong', { days: diffDays });
      }
      return d.toLocaleDateString(locale);
    },
    [locale, t]
  );

  /** Format a number using the app's locale (adds thousand separators, etc.) */
  const formatNumber = useCallback(
    (value: number, options?: Intl.NumberFormatOptions) => {
      return value.toLocaleString(locale, options);
    },
    [locale]
  );

  return { formatDate, formatRelativeDate, formatNumber, locale };
}
