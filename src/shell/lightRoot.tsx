import type { ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { ErrorBoundary } from '@/shell/ErrorBoundary';
import { LocaleProvider, preloadLocale } from '@/i18n/context';
import { detectBrowserLocale } from '@/i18n/detection';
import { isLocale } from '@/i18n/types';
import type { Locale } from '@/i18n/types';
import { useSettingsStore } from '@/core/store/settings';

/**
 * A root for a page without the editor, the 3D bundle and the stores. What can
 * throw runs in this call, where the caller catches it, and not in the wait
 * for the text.
 */
export function lightRoot(): (page: ReactNode) => Promise<void> {
  const rootElement = document.getElementById('root');
  if (!rootElement) throw new Error('Root element not found');

  const saved = useSettingsStore.getState().settings.locale;
  const initialLocale: Locale = saved !== 'auto' && isLocale(saved) ? saved : detectBrowserLocale();
  document.documentElement.lang = initialLocale === 'pt-BR' ? 'pt' : initialLocale;

  const root = createRoot(rootElement);
  return async (page) => {
    await preloadLocale(initialLocale);
    root.render(
      <ErrorBoundary>
        <LocaleProvider
          initialLocale={initialLocale}
          onLocaleChange={(locale) => useSettingsStore.getState().updateSetting('locale', locale)}
        >
          {page}
        </LocaleProvider>
      </ErrorBoundary>
    );
  };
}
