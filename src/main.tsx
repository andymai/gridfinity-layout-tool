import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App.tsx';
import { ErrorBoundary } from '@/shell/ErrorBoundary';
import { LocaleProvider, preloadLocale } from '@/i18n/context.tsx';
import { detectBrowserLocale } from '@/i18n/detection.ts';
import { isLocale } from '@/i18n/types.ts';
import { useSettingsStore } from '@/core/store/settings.ts';
import {
  initAnalytics,
  listenForCspViolations,
  listenForPwaInstallAvailability,
} from '@/shared/analytics/posthog';
import { captureInstallPrompt } from '@/shared/pwa/installPrompt';
import { getMlTelemetry } from '@/shared/analytics/useMLTracking';
import { useLayoutStore } from '@/core/store/layout';
import { noteStoredCopy } from '@/core/store/openLayoutSaves';
import { useLibraryStore } from '@/core/store/library.ts';
import { useSharedWithMeStore } from '@/core/store/sharedWithMe.ts';
import { initializeLayoutLibrary, loadSharedWithMe } from '@/core/storage';
import { getUserMessage, isErr, isOk } from '@/core/result';
import type { Locale } from '@/i18n/types.ts';
import { recoverFromBadWwwMigration } from '@/core/storage/wwwMigrationRecovery';
import { bootScanPage } from '@/shell/bootScanPage';
import {
  connectEventStoreToBus,
  connectFillAnalytics,
  connectLibraryPersistence,
  connectSelectionPruning,
  eventBus,
} from '@/core/cqrs';
import { connectDesignLinking } from '@/features/design-linking/subscribers';
import { InitErrorFallback } from '@/shell/InitErrorFallback';
import { isSmokeMode } from '@/shared/utils/smokeMode';
import { installTranslationDomGuard } from '@/shared/utils/translationDomGuard';
import { followClearsInOtherTabs } from '@/core/storage/dataCleared';
import { finishPendingWipe } from '@/core/sync/wipeLocal';
import { syncAdapters } from '@/shared/sync/syncAdapters';
import { isScanPath } from '@/features/scan-capture';
import { appAddress, returnKind } from '@/shared/supporter/returnTab';
import { applyDefaultLanding, isFirstVisit } from '@/shell/defaultLanding';

// Browser page-translation rewraps text nodes under React, which otherwise
// crashes the reconciler with insertBefore/removeChild NotFoundError. Install
// the guard before any DOM is created so every boot path is covered.
installTranslationDomGuard();

const returned = returnKind();

// Smoke mode (?smoke=1) boots a synthetic fixture and reports back to a parent listener.
// Must short-circuit ahead of www-migration paths, which would otherwise reload/redirect
// during a smoke harness run. The boot module is dynamically imported so it doesn't
// bloat the main bundle (smoke runs only in CI / iframe gate, never in user browsers).
if (isSmokeMode()) {
  void import('./shell/smokeBoot').then(({ runSmokeBoot }) => runSmokeBoot());
} else if (recoverFromBadWwwMigration()) {
  // Reload triggered — stop all further initialization.
} else if (window.__wwwMigrationPending) {
  void import('./core/storage/wwwMigration')
    .then(({ runWwwMigration }) => runWwwMigration())
    .catch(() => {
      // If the migration module fails to load (network error, CSP), show the overlay
      // with an error so the user isn't stuck on a blank page.
      const overlay = document.getElementById('www-migration-overlay');
      if (overlay) {
        overlay.style.display = 'flex';
        const msg = overlay.querySelector('[data-migration-message]');
        if (msg) msg.textContent = 'Something went wrong. Please refresh the page.';
      }
    });
  // Stop here — don't initialize analytics or mount React
} else if (isScanPath()) {
  // Lightweight phone capture route. Mounted from its own chunk so it never
  // pulls the editor, the 3D bundle, or the layout/library store hydration.
  void bootScanPage();
} else if (returned !== null) {
  // The maker's work is open in another tab, and the whole app here would open it a second time.
  void import('./shell/returnTabBoot')
    .then(({ runReturnTabBoot }) => runReturnTabBoot(returned))
    .catch(() => window.location.replace(appAddress()));
} else {
  const stopFollowing = followClearsInOtherTabs();
  const firstVisit = isFirstVisit();
  // Initialize Posthog analytics (no-op in dev)
  initAnalytics();
  listenForCspViolations();
  applyDefaultLanding(firstVisit);
  listenForPwaInstallAvailability();
  captureInstallPrompt();

  // Lazily initialize ML telemetry — the module is ~104 KB and not needed for
  // first paint. The shared loader never rejects (a stale-bundle load failure
  // resolves null and latches tracking off), so a bare `.then` cannot leak an
  // unhandled rejection per pageload.
  void getMlTelemetry().then((ml) => {
    if (!ml) return;
    ml.setLayoutStoreRef(() => useLayoutStore.getState(), useLayoutStore.subscribe);
    ml.initMLTelemetry();
  });

  // Prevent pinch-to-zoom on iOS (Safari ignores viewport meta since iOS 10)
  document.addEventListener('gesturestart', (e) => e.preventDefault());
  document.addEventListener('gesturechange', (e) => e.preventDefault());
  document.addEventListener('gestureend', (e) => e.preventDefault());

  // Prevent multi-touch zoom on all mobile browsers
  document.addEventListener(
    'touchmove',
    (e) => {
      if (e.touches.length > 1) {
        e.preventDefault();
      }
    },
    { passive: false }
  );

  // Resolve initial locale from settings (sync - no async load needed for this)
  function resolveInitialLocale(): Locale {
    const savedLocale = useSettingsStore.getState().settings.locale;
    if (savedLocale !== 'auto' && isLocale(savedLocale)) {
      return savedLocale;
    }
    return detectBrowserLocale();
  }

  const initialLocale = resolveInitialLocale();
  const textLoaded = preloadLocale(initialLocale);

  // Set initial lang attribute on <html>
  document.documentElement.lang = initialLocale === 'pt-BR' ? 'pt' : initialLocale;

  // Persist locale changes to settings store
  function handleLocaleChange(locale: Locale): void {
    useSettingsStore.getState().updateSetting('locale', locale);
  }

  const rootElement = document.getElementById('root');
  if (!rootElement) {
    throw new Error('Root element not found');
  }

  // Hydrate stores from IndexedDB, and load the text, before mounting React so
  // the first paint renders the real app layout — no Suspense spinner, no CLS,
  // no raw translation keys.
  let initError: Error | undefined;

  const hydrated = finishPendingWipe(syncAdapters, stopFollowing)
    .then(initializeLayoutLibrary)
    .then((started) => {
      if (isErr(started)) {
        const { cause } = started.error;
        initError = cause instanceof Error ? cause : new Error(getUserMessage(started.error));
        return;
      }
      const { library, activeLayout } = started.value;
      useLibraryStore.getState().initLibrary(library);
      useLayoutStore.getState().importLayout(activeLayout, library.activeLayoutId, 'init');
      noteStoredCopy(library.activeLayoutId, useLayoutStore.getState().layout);

      const sharedWithMeResult = loadSharedWithMe();
      useSharedWithMeStore
        .getState()
        .init(isOk(sharedWithMeResult) ? sharedWithMeResult.value : []);

      // Connect CQRS event store — persists domain events to IndexedDB asynchronously
      connectEventStoreToBus();

      // Connect selection pruning — automatically cleans stale bin/layer/category
      // references from selection store when entities are deleted or moved
      connectSelectionPruning(eventBus);

      // Persist library to IndexedDB immediately when cloudShare metadata changes
      // (other library fields are persisted via useAutoSave's debounced flow)
      connectLibraryPersistence(eventBus);

      // Forward bin.layerFilled events to PostHog/mlTracking — replaces the
      // v1 _fillMeta side-channel that the layout store used to set on fills
      connectFillAnalytics(eventBus);

      // Connect design-linking — bridges CQRS events to syncEventBus for
      // design dimension cascade between linked bins and designs
      connectDesignLinking(eventBus);
    })
    .catch((e: unknown) => {
      initError = e instanceof Error ? e : new Error(String(e));
    });

  void Promise.all([hydrated, textLoaded]).then(() => {
    // Note: StrictMode disabled due to react-three-fiber WebGL context issues
    // R3F's Canvas doesn't handle StrictMode's double-mount cycle well
    createRoot(rootElement).render(
      <ErrorBoundary>
        <LocaleProvider initialLocale={initialLocale} onLocaleChange={handleLocaleChange}>
          {initError ? <InitErrorFallback error={initError} /> : <App />}
        </LocaleProvider>
      </ErrorBoundary>
    );
  });
} // end else — www migration check
