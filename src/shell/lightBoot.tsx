import type { ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { ErrorBoundary } from '@/shell/ErrorBoundary';
import { LocaleProvider, preloadLocale } from '@/i18n/context';
import { detectBrowserLocale } from '@/i18n/detection';
import { isLocale } from '@/i18n/types';
import type { Locale } from '@/i18n/types';
import { useSettingsStore } from '@/core/store/settings';
import { announceReturn } from '@/shared/supporter/returnTab';
import type { ReturnKind } from '@/shared/supporter/returnTab';
import { ReturnTab } from '@/shell/ReturnTab';

/**
 * A root for a page without the editor, the 3D bundle and the stores. What can
 * throw runs in this call, where the caller catches it, and not in the wait
 * for the text. In one file with the page of a returned tab, because `scanBoot` uses it
 * too, and a file of its own would be one more request.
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

/** Tells the tab where the maker works, and closes this one. A browser that does not allow that shows the page. */
export function runReturnTabBoot(kind: ReturnKind): Promise<void> {
  const show = lightRoot();
  announceReturn(kind);
  window.close();
  return show(<ReturnTab kind={kind} />);
}
