/**
 * Tests for i18n context and provider.
 */

import { describe, it, expect, vi, beforeEach, afterEach, beforeAll, afterAll } from 'vitest';
import { renderHook, render, screen, waitFor, act } from '@testing-library/react';
import type { ReactNode } from 'react';
import {
  LocaleProvider,
  useTranslation,
  useLocale,
  useCurrentLocale,
  useFormatting,
  getStaticTranslation,
  getEnglishText,
  preloadLocale,
  PRELOAD_LIMIT_MS,
  _setLoadedEn,
  _resetActiveTranslations,
} from '@/i18n/context';
import { switchLiveLocale } from '@/i18n/liveLocale';
import en from '@/i18n/locales/en';

// Seed the English translation cache so getStaticTranslation works in tests
beforeAll(() => {
  _setLoadedEn(en);
});

afterAll(() => {
  _setLoadedEn(null);
});

// A provider that unmounts before its strings arrive still makes them the active ones,
// so the next test could start in another test's language.
afterEach(async () => {
  await act(() => vi.dynamicImportSettled());
  vi.doUnmock('@/i18n/locales/de.json');
  _resetActiveTranslations();
});

describe('getStaticTranslation', () => {
  it('returns translated string for valid key', () => {
    const result = getStaticTranslation('common.save');
    expect(result).toBe('Save');
  });

  it('returns key itself when key is missing', () => {
    const result = getStaticTranslation('nonexistent.key');
    expect(result).toBe('nonexistent.key');
  });

  it('interpolates variables correctly', () => {
    const result = getStaticTranslation('toast.binsDeleted', { count: 5 });
    expect(result).toBe('Deleted 5 bins');
  });

  it('interpolates multiple variables', () => {
    const result = getStaticTranslation('date.daysAgo', { days: 3 });
    expect(result).toBe('3d ago');
  });

  it('returns template without interpolation when vars is undefined', () => {
    const result = getStaticTranslation('common.save', undefined);
    expect(result).toBe('Save');
  });

  it('converts non-string variable values to strings', () => {
    const result = getStaticTranslation('toast.binsDeleted', { count: 42 });
    expect(result).toBe('Deleted 42 bins');
  });
});

describe('getStaticTranslation under a loaded locale', () => {
  afterEach(() => {
    _resetActiveTranslations();
  });

  it('follows the locale the provider loaded', async () => {
    const wrapper = ({ children }: { children: ReactNode }) => (
      <LocaleProvider initialLocale="de">{children}</LocaleProvider>
    );
    const { result } = renderHook(() => useTranslation(), { wrapper });

    await waitFor(() => expect(result.current('common.save')).not.toBe('Save'));
    expect(getStaticTranslation('common.save')).toBe(result.current('common.save'));
  });
});

describe('getEnglishText', () => {
  afterEach(() => {
    _resetActiveTranslations();
    _setLoadedEn(en);
  });

  it('picks the plural form and fills the variables', () => {
    expect(getEnglishText('toast.binsDeleted', { count: 1 })).toBe('Deleted 1 bin');
    expect(getEnglishText('toast.binsDeleted', { count: 5 })).toBe('Deleted 5 bins');
    expect(getEnglishText('date.daysAgo', { days: 3 })).toBe('3d ago');
    expect(getEnglishText('toast.binsDeleted')).toBe('Deleted {count} bins');
  });

  it('stays in English under a loaded locale', async () => {
    const wrapper = ({ children }: { children: ReactNode }) => (
      <LocaleProvider initialLocale="de">{children}</LocaleProvider>
    );
    const { result } = renderHook(() => useTranslation(), { wrapper });

    await waitFor(() => expect(result.current('common.save')).not.toBe('Save'));
    expect(getEnglishText('common.save')).toBe('Save');
  });

  it('gives the key before English loads', () => {
    _setLoadedEn(null);
    expect(getEnglishText('common.save')).toBe('common.save');
  });
});

describe('LocaleProvider + useTranslation', () => {
  it('provides translation function that returns translated strings', async () => {
    const wrapper = ({ children }: { children: ReactNode }) => (
      <LocaleProvider initialLocale="en">{children}</LocaleProvider>
    );

    const { result } = renderHook(() => useTranslation(), { wrapper });

    await waitFor(() => {
      expect(result.current('common.save')).toBe('Save');
    });
    expect(result.current('common.cancel')).toBe('Cancel');
  });

  it('falls back to key for missing translation keys', async () => {
    const wrapper = ({ children }: { children: ReactNode }) => (
      <LocaleProvider initialLocale="en">{children}</LocaleProvider>
    );

    const { result } = renderHook(() => useTranslation(), { wrapper });

    await waitFor(() => {
      expect(result.current('missing.key')).toBe('missing.key');
    });
  });

  it('interpolates variables in translations', async () => {
    const wrapper = ({ children }: { children: ReactNode }) => (
      <LocaleProvider initialLocale="en">{children}</LocaleProvider>
    );

    const { result } = renderHook(() => useTranslation(), { wrapper });

    await waitFor(() => {
      expect(result.current('toast.binsDeleted', { count: 7 })).toBe('Deleted 7 bins');
    });
  });

  it('handles undefined vars parameter', async () => {
    const wrapper = ({ children }: { children: ReactNode }) => (
      <LocaleProvider initialLocale="en">{children}</LocaleProvider>
    );

    const { result } = renderHook(() => useTranslation(), { wrapper });

    await waitFor(() => {
      expect(result.current('common.save')).toBe('Save');
    });
  });
});

describe('plural forms', () => {
  afterEach(() => {
    _resetActiveTranslations();
  });

  const wrapperFor =
    (locale: 'en' | 'pl') =>
    ({ children }: { children: ReactNode }) => (
      <LocaleProvider initialLocale={locale}>{children}</LocaleProvider>
    );

  it('picks the English singular and plural from the count', async () => {
    const { result } = renderHook(() => useTranslation(), { wrapper: wrapperFor('en') });

    await waitFor(() => expect(result.current('layers.binCount', { count: 1 })).toBe('1 bin'));
    expect(result.current('layers.binCount', { count: 0 })).toBe('0 bins');
    expect(result.current('layers.binCount', { count: 2 })).toBe('2 bins');
  });

  it('uses every form a language has, not just one and other', async () => {
    const { result } = renderHook(() => useTranslation(), { wrapper: wrapperFor('pl') });

    await waitFor(() => expect(result.current('layers.binCount', { count: 3 })).toBe('3 biny'));
    expect(result.current('layers.binCount', { count: 1 })).toBe('1 bin');
    expect(result.current('layers.binCount', { count: 5 })).toBe('5 binów');
    expect(result.current('layers.binCount', { count: 22 })).toBe('22 biny');
  });

  it('reads a numeric string count and falls back to _other without one', async () => {
    const { result } = renderHook(() => useTranslation(), { wrapper: wrapperFor('pl') });

    await waitFor(() => expect(result.current('layers.binCount', { count: '3' })).toBe('3 biny'));
    expect(result.current('layers.binCount')).toBe('{count} binów');
  });

  it('applies the same rules outside React', async () => {
    const { result } = renderHook(() => useTranslation(), { wrapper: wrapperFor('pl') });

    await waitFor(() => expect(result.current('layers.binCount', { count: 3 })).toBe('3 biny'));
    expect(getStaticTranslation('layers.binCount', { count: 3 })).toBe('3 biny');
  });
});

describe('interpolated values', () => {
  const name = "Budget $& $$ $' $` {count}";

  afterEach(() => {
    _resetActiveTranslations();
  });

  it('inserts user text literally outside React', () => {
    expect(getStaticTranslation('layouts.importedName', { name })).toBe(`${name} (imported)`);
    expect(getStaticTranslation('layers.confirmDelete.message', { name, count: 2 })).toBe(
      `Delete "${name}"? The 2 bins on this layer will be moved to the Stash.`
    );
  });

  it('inserts user text literally through the provider, on the plural path too', async () => {
    const wrapper = ({ children }: { children: ReactNode }) => (
      <LocaleProvider initialLocale="en">{children}</LocaleProvider>
    );
    const { result } = renderHook(() => useLocale(), { wrapper });

    await waitFor(() => expect(result.current.isReady).toBe(true));
    expect(result.current.t('layouts.importedName', { name })).toBe(`${name} (imported)`);
    expect(result.current.t('layers.confirmDelete.message', { name, count: 1 })).toBe(
      `Delete "${name}"? The 1 bin on this layer will be moved to the Stash.`
    );
  });
});

describe('LocaleProvider + useLocale', () => {
  it('provides locale, setLocale, and isLoading', async () => {
    const wrapper = ({ children }: { children: ReactNode }) => (
      <LocaleProvider initialLocale="en">{children}</LocaleProvider>
    );

    const { result } = renderHook(() => useLocale(), { wrapper });

    await waitFor(() => {
      expect(result.current.isLoading).toBe(false);
    });
    expect(result.current.locale).toBe('en');
    expect(typeof result.current.setLocale).toBe('function');
  });

  it('provides translation function via context', async () => {
    const wrapper = ({ children }: { children: ReactNode }) => (
      <LocaleProvider initialLocale="en">{children}</LocaleProvider>
    );

    const { result } = renderHook(() => useLocale(), { wrapper });

    await waitFor(() => {
      expect(result.current.t('common.save')).toBe('Save');
    });
  });

  it('switches its language from outside React, and stores the switched locale', async () => {
    const onLocaleChange = vi.fn();
    const wrapper = ({ children }: { children: ReactNode }) => (
      <LocaleProvider initialLocale="en" onLocaleChange={onLocaleChange}>
        {children}
      </LocaleProvider>
    );
    const { result, unmount } = renderHook(() => useLocale(), { wrapper });
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    act(() => switchLiveLocale('de'));
    await waitFor(() => expect(result.current.t('common.save')).toBe('Speichern'));
    expect(result.current.locale).toBe('de');
    expect(onLocaleChange).toHaveBeenCalledWith('de');

    unmount();
    onLocaleChange.mockClear();
    switchLiveLocale('fr');
    expect(onLocaleChange).not.toHaveBeenCalled();
  });

  it('has isLoading false after English locale loads', async () => {
    const wrapper = ({ children }: { children: ReactNode }) => (
      <LocaleProvider initialLocale="en">{children}</LocaleProvider>
    );

    const { result } = renderHook(() => useLocale(), { wrapper });

    await waitFor(() => {
      expect(result.current.isLoading).toBe(false);
    });
  });
});

describe('fallback strings', () => {
  afterEach(() => {
    _setLoadedEn(en);
  });

  it.each([
    'layout.drawerLinkName',
    'toast.drawerLinkOpened',
    'toast.drawerLinkInvalid',
    'toast.layoutCreateFailed',
    'layouts.copyName',
    'layouts.importedName',
    // The error screens show these when the app fails before a locale loads.
    'errorBoundary.heading',
    'errorBoundary.description',
    'errorBoundary.panelDescription',
    'errorBoundary.hint',
    'errorBoundary.tryAgain',
    'errorBoundary.undoLastChange',
    'errorBoundary.downloadBackup',
    'errorBoundary.backupDone',
    'errorBoundary.backupError',
    'pwaUpdate.reload',
  ])('resolves %s exactly as en.ts does before any locale loads', (key) => {
    _setLoadedEn(null);
    _resetActiveTranslations();
    expect(getStaticTranslation(key)).toBe(en[key]);
  });
});

describe('LocaleProvider readiness', () => {
  afterEach(() => {
    _resetActiveTranslations();
  });

  it('is not ready on first render and becomes ready once the locale loads', async () => {
    const wrapper = ({ children }: { children: ReactNode }) => (
      <LocaleProvider initialLocale="de">{children}</LocaleProvider>
    );

    const { result } = renderHook(() => useLocale(), { wrapper });
    expect(result.current.isReady).toBe(false);

    await waitFor(() => {
      expect(result.current.isReady).toBe(true);
    });
    expect(result.current.t('toast.layoutCreated')).toBe('Neues Layout erstellt');
  });
});

describe('preloadLocale', () => {
  beforeEach(() => {
    _setLoadedEn(null);
    _resetActiveTranslations();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.doUnmock('@/i18n/locales/de.json');
    vi.doUnmock('@/i18n/locales/fr.json');
    _resetActiveTranslations();
    _setLoadedEn(en);
  });

  /** Mounts a provider and records the text of every render, the first one included. */
  function renderSave(locale: 'en' | 'de' | 'fr') {
    const renders: string[] = [];
    const { result } = renderHook(
      () => {
        const context = useLocale();
        renders.push(context.t('common.save'));
        return context;
      },
      {
        wrapper: ({ children }: { children: ReactNode }) => (
          <LocaleProvider initialLocale={locale}>{children}</LocaleProvider>
        ),
      }
    );
    return { renders, result };
  }

  it.each([
    ['en', 'Save'],
    ['de', 'Speichern'],
  ] as const)(
    'gives the first render the %s strings, and loads nothing again',
    async (locale, save) => {
      await preloadLocale(locale);
      expect(getStaticTranslation('common.save')).toBe(save);
      expect(getEnglishText('common.save')).toBe('Save');

      const { renders, result } = renderSave(locale);
      expect(result.current.isReady).toBe(true);
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 20));
      });
      expect(renders).toEqual([save]);
    }
  );

  it('leaves the provider to load a locale that is not the preloaded one', async () => {
    await preloadLocale('en');

    const { result } = renderSave('de');
    expect(result.current.isReady).toBe(false);
    await waitFor(() => expect(result.current.t('common.save')).toBe('Speichern'));
  });

  it('still switches the language after a preload', async () => {
    await preloadLocale('en');
    const { result } = renderSave('en');

    act(() => result.current.setLocale('de'));
    await waitFor(() => expect(result.current.t('common.save')).toBe('Speichern'));
    act(() => result.current.setLocale('en'));
    await waitFor(() => expect(result.current.t('common.save')).toBe('Save'));
  });

  it('resolves when the import is rejected, and the app renders without the strings', async () => {
    vi.doMock('@/i18n/locales/de.json', () => {
      throw new Error('Failed to load');
    });

    await expect(preloadLocale('de')).resolves.toBeUndefined();

    const { renders, result } = renderSave('de');
    expect(renders).toEqual(['common.save']);
    await waitFor(() => expect(result.current.isReady).toBe(true));
    expect(result.current.t('common.loading')).toBe('Loading...');
  });

  it('stops waiting for a slow locale, and drops the strings if they come later', async () => {
    let answer: (module: { default: Record<string, string> }) => void = () => {};
    vi.doMock(
      '@/i18n/locales/fr.json',
      () =>
        new Promise((resolve) => {
          answer = resolve;
        })
    );
    vi.useFakeTimers();
    let settled = false;
    const wait = preloadLocale('fr').then(() => {
      settled = true;
    });

    await vi.advanceTimersByTimeAsync(PRELOAD_LIMIT_MS - 1);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await wait;
    vi.useRealTimers();

    // A language that the user picks meanwhile must not be replaced.
    const { result } = renderSave('de');
    await waitFor(() => expect(result.current.t('common.save')).toBe('Speichern'));
    answer({ default: { 'common.save': 'Enregistrer' } });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(getStaticTranslation('common.save')).toBe('Speichern');
  });
});

describe('useTranslation outside provider', () => {
  it('falls back to getStaticTranslation when used outside LocaleProvider', () => {
    const { result } = renderHook(() => useTranslation());
    // Returns a working translation function (static English fallback)
    expect(result.current('common.save')).toBe('Save');
    // Unknown keys return the key itself
    expect(result.current('unknown.key')).toBe('unknown.key');
  });
});

describe('useLocale outside provider', () => {
  it('throws error when used outside LocaleProvider', () => {
    expect(() => {
      renderHook(() => useLocale());
    }).toThrow('useLocale must be used within a LocaleProvider');
  });
});

describe('useCurrentLocale', () => {
  it('returns the provider locale', () => {
    const wrapper = ({ children }: { children: ReactNode }) => (
      <LocaleProvider initialLocale="de">{children}</LocaleProvider>
    );
    const { result } = renderHook(() => useCurrentLocale(), { wrapper });
    expect(result.current).toBe('de');
  });

  it('degrades to "en" outside a provider instead of throwing', () => {
    const { result } = renderHook(() => useCurrentLocale());
    expect(result.current).toBe('en');
  });
});

describe('useFormatting outside provider', () => {
  it('throws error when used outside LocaleProvider', () => {
    expect(() => {
      renderHook(() => useFormatting());
    }).toThrow('useFormatting must be used within a LocaleProvider');
  });
});

describe('useFormatting', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2024-01-15T12:00:00Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  /** Render useFormatting and wait for locale to load (vi.waitFor works with fake timers) */
  async function renderFormattingHook() {
    const wrapper = ({ children }: { children: ReactNode }) => (
      <LocaleProvider initialLocale="en">{children}</LocaleProvider>
    );
    const { result } = renderHook(() => useFormatting(), { wrapper });
    await vi.waitFor(() => {
      expect(result.current).not.toBeNull();
    });
    return result;
  }

  it('provides formatting functions and locale', async () => {
    const result = await renderFormattingHook();

    expect(typeof result.current.formatDate).toBe('function');
    expect(typeof result.current.formatNumber).toBe('function');
    expect(typeof result.current.formatRelativeDate).toBe('function');
    expect(result.current.locale).toBe('en');
  });

  describe('formatDate', () => {
    it('formats Date object', async () => {
      const result = await renderFormattingHook();

      const date = new Date('2024-01-15T12:00:00Z');
      const formatted = result.current.formatDate(date);
      expect(formatted).toMatch(/1\/15\/2024/);
    });

    it('formats date string', async () => {
      const result = await renderFormattingHook();

      const formatted = result.current.formatDate('2024-01-15T12:00:00Z');
      expect(formatted).toMatch(/1\/15\/2024/);
    });

    it('formats timestamp number', async () => {
      const result = await renderFormattingHook();

      const timestamp = new Date('2024-01-15T12:00:00Z').getTime();
      const formatted = result.current.formatDate(timestamp);
      expect(formatted).toMatch(/1\/15\/2024/);
    });

    it('respects options parameter', async () => {
      const result = await renderFormattingHook();

      const date = new Date('2024-01-15T12:00:00Z');
      const formatted = result.current.formatDate(date, {
        year: 'numeric',
        month: 'long',
        day: 'numeric',
      });
      expect(formatted).toMatch(/January/);
    });
  });

  describe('formatNumber', () => {
    it('formats numbers according to locale', async () => {
      const result = await renderFormattingHook();

      const formatted = result.current.formatNumber(1234.56);
      expect(formatted).toBe('1,234.56');
    });

    it('respects options parameter', async () => {
      const result = await renderFormattingHook();

      const formatted = result.current.formatNumber(1234.56, {
        style: 'currency',
        currency: 'USD',
      });
      expect(formatted).toMatch(/\$1,234\.56/);
    });
  });

  describe('formatRelativeDate', () => {
    it('returns "Today" for today', async () => {
      const result = await renderFormattingHook();

      const today = new Date('2024-01-15T12:00:00Z');
      const formatted = result.current.formatRelativeDate(today);
      expect(formatted).toBe('Today');
    });

    it('returns "Yesterday" for yesterday', async () => {
      const result = await renderFormattingHook();

      const yesterday = new Date('2024-01-14T12:00:00Z');
      const formatted = result.current.formatRelativeDate(yesterday);
      expect(formatted).toBe('Yesterday');
    });

    it('returns "Xd ago" for days within a week (short format)', async () => {
      const result = await renderFormattingHook();

      const threeDaysAgo = new Date('2024-01-12T12:00:00Z');
      const formatted = result.current.formatRelativeDate(threeDaysAgo, true);
      expect(formatted).toBe('3d ago');
    });

    it('returns "X days ago" for days within a week (long format)', async () => {
      const result = await renderFormattingHook();

      const threeDaysAgo = new Date('2024-01-12T12:00:00Z');
      const formatted = result.current.formatRelativeDate(threeDaysAgo, false);
      expect(formatted).toBe('3 days ago');
    });

    it('returns formatted date for dates older than 7 days', async () => {
      const result = await renderFormattingHook();

      const tenDaysAgo = new Date('2024-01-05T12:00:00Z');
      const formatted = result.current.formatRelativeDate(tenDaysAgo);
      expect(formatted).toMatch(/1\/5\/2024/);
    });

    it('handles string dates', async () => {
      const result = await renderFormattingHook();

      const formatted = result.current.formatRelativeDate('2024-01-14T12:00:00Z');
      expect(formatted).toBe('Yesterday');
    });

    it('handles timestamp numbers', async () => {
      const result = await renderFormattingHook();

      const yesterday = new Date('2024-01-14T12:00:00Z').getTime();
      const formatted = result.current.formatRelativeDate(yesterday);
      expect(formatted).toBe('Yesterday');
    });

    it('returns "Just now" for dates less than 1 minute ago with includeTime', async () => {
      const result = await renderFormattingHook();

      const justNow = new Date('2024-01-15T11:59:30Z');
      const formatted = result.current.formatRelativeDate(justNow, { includeTime: true });
      expect(formatted).toBe('Just now');
    });

    it('returns "Xm ago" for minutes with includeTime', async () => {
      const result = await renderFormattingHook();

      const fifteenMinutesAgo = new Date('2024-01-15T11:45:00Z');
      const formatted = result.current.formatRelativeDate(fifteenMinutesAgo, {
        includeTime: true,
      });
      expect(formatted).toBe('15m ago');
    });

    it('returns "Xh ago" for hours with includeTime', async () => {
      const result = await renderFormattingHook();

      const threeHoursAgo = new Date('2024-01-15T09:00:00Z');
      const formatted = result.current.formatRelativeDate(threeHoursAgo, { includeTime: true });
      expect(formatted).toBe('3h ago');
    });

    it('respects shortFormat option in object form', async () => {
      const result = await renderFormattingHook();

      const threeDaysAgo = new Date('2024-01-12T12:00:00Z');
      const formatted = result.current.formatRelativeDate(threeDaysAgo, { shortFormat: false });
      expect(formatted).toBe('3 days ago');
    });
  });
});

describe('LocaleProvider setLocale', () => {
  it('calls onLocaleChange callback when locale is changed', async () => {
    const onLocaleChange = vi.fn();

    const wrapper = ({ children }: { children: ReactNode }) => (
      <LocaleProvider initialLocale="en" onLocaleChange={onLocaleChange}>
        {children}
      </LocaleProvider>
    );

    const { result } = renderHook(() => useLocale(), { wrapper });

    // Wait for initial locale load before interacting
    await waitFor(() => {
      expect(result.current.isLoading).toBe(false);
    });

    await act(async () => {
      result.current.setLocale('de');
    });

    expect(onLocaleChange).toHaveBeenCalledWith('de');
    expect(onLocaleChange).toHaveBeenCalledTimes(1);
  });

  it('updates locale state when setLocale is called', async () => {
    const wrapper = ({ children }: { children: ReactNode }) => (
      <LocaleProvider initialLocale="en">{children}</LocaleProvider>
    );

    const { result } = renderHook(() => useLocale(), { wrapper });

    // Wait for initial locale load
    await waitFor(() => {
      expect(result.current.isLoading).toBe(false);
    });
    expect(result.current.locale).toBe('en');

    await act(async () => {
      result.current.setLocale('de');
    });

    await waitFor(() => {
      expect(result.current.locale).toBe('de');
    });
  });

  it('switches back to English from another locale', async () => {
    const wrapper = ({ children }: { children: ReactNode }) => (
      <LocaleProvider initialLocale="de">{children}</LocaleProvider>
    );

    const { result } = renderHook(() => useLocale(), { wrapper });

    await waitFor(() => {
      expect(result.current.locale).toBe('de');
      expect(result.current.isLoading).toBe(false);
    });

    await act(async () => {
      result.current.setLocale('en');
    });

    await waitFor(() => {
      expect(result.current.locale).toBe('en');
      expect(result.current.isLoading).toBe(false);
    });
  });

  it('handles race condition when locale changes rapidly', async () => {
    const wrapper = ({ children }: { children: ReactNode }) => (
      <LocaleProvider initialLocale="en">{children}</LocaleProvider>
    );

    const { result } = renderHook(() => useLocale(), { wrapper });

    // Wait for initial locale load before interacting
    await waitFor(() => {
      expect(result.current.isLoading).toBe(false);
    });

    await act(async () => {
      result.current.setLocale('de');
      result.current.setLocale('fr');
    });

    await waitFor(() => {
      expect(result.current.locale).toBe('fr');
      expect(result.current.isLoading).toBe(false);
    });
  });
});

describe('LocaleProvider with non-English initial locale', () => {
  it('renders children immediately for non-English locale (no CLS spinner)', () => {
    render(
      <LocaleProvider initialLocale="de">
        <div data-testid="content">Content</div>
      </LocaleProvider>
    );

    // Children should be visible on the very first render — no loading spinner
    expect(screen.getByTestId('content')).toBeInTheDocument();
    expect(screen.queryByRole('status', { name: 'Loading' })).not.toBeInTheDocument();
  });

  it('renders children immediately for English locale (no CLS spinner)', () => {
    render(
      <LocaleProvider initialLocale="en">
        <div data-testid="content">Content</div>
      </LocaleProvider>
    );

    // Children should be visible immediately — no loading spinner
    expect(screen.getByTestId('content')).toBeInTheDocument();
    expect(screen.queryByRole('status', { name: 'Loading' })).not.toBeInTheDocument();
  });

  it('eventually loads non-English locale and shows content', async () => {
    render(
      <LocaleProvider initialLocale="de">
        <div data-testid="content">Content</div>
      </LocaleProvider>
    );

    await waitFor(
      () => {
        expect(screen.getByTestId('content')).toBeInTheDocument();
      },
      { timeout: 3000 }
    );
  });

  it('falls back to English when locale loading fails', async () => {
    // Mock a locale loader to throw an error
    vi.doMock('@/i18n/locales/de.json', () => {
      throw new Error('Failed to load');
    });

    const wrapper = ({ children }: { children: ReactNode }) => (
      <LocaleProvider initialLocale="de">{children}</LocaleProvider>
    );

    const { result } = renderHook(() => useLocale(), { wrapper });

    // Should eventually fall back to English translations
    await waitFor(() => expect(result.current.isReady).toBe(true));

    // Translation should work with English fallback
    expect(result.current.t('common.save')).toBe('Save');
  });
});

describe('LocaleProvider with a locale module that has no strings', () => {
  afterEach(() => {
    vi.doUnmock('@/i18n/locales/ka.json');
    _resetActiveTranslations();
  });

  it('t falls back to english when locale strings are undefined', async () => {
    vi.doMock('@/i18n/locales/ka.json', () => ({ default: undefined }));
    const wrapper = ({ children }: { children: ReactNode }) => (
      <LocaleProvider initialLocale="ka">{children}</LocaleProvider>
    );
    const { result } = renderHook(() => useLocale(), { wrapper });

    await waitFor(() => expect(result.current.isReady).toBe(true));
    expect(result.current.t('loading.baseplate')).toBe(en['loading.baseplate']);
    expect(result.current.t('layers.binCount', { count: 2 })).toBe('2 bins');
    expect(result.current.t('missing.key')).toBe('missing.key');
    expect(getStaticTranslation('loading.baseplate')).toBe(en['loading.baseplate']);
  });

  it('t keeps returning translated text when locale strings are loaded', async () => {
    const wrapper = ({ children }: { children: ReactNode }) => (
      <LocaleProvider initialLocale="de">{children}</LocaleProvider>
    );
    const { result } = renderHook(() => useLocale(), { wrapper });

    await waitFor(() => expect(result.current.isReady).toBe(true));
    expect(result.current.t('loading.baseplate')).toBe('Grundplatten-Generator wird geladen');
    expect(result.current.t('missing.key')).toBe('missing.key');
  });
});

describe('LocaleProvider document updates', () => {
  beforeEach(() => {
    // Mock document structure for testing
    document.documentElement.lang = 'en';
    document.title = '';

    const metaTags = [
      { name: 'description' },
      { property: 'og:locale' },
      { property: 'og:title' },
      { property: 'og:description' },
      { name: 'twitter:title' },
      { name: 'twitter:description' },
    ];

    metaTags.forEach((tag) => {
      const existing = tag.name
        ? document.querySelector(`meta[name="${tag.name}"]`)
        : document.querySelector(`meta[property="${tag.property}"]`);

      if (!existing) {
        const meta = document.createElement('meta');
        if (tag.name) {
          meta.setAttribute('name', tag.name);
        } else if (tag.property) {
          meta.setAttribute('property', tag.property);
        }
        meta.setAttribute('content', '');
        document.head.appendChild(meta);
      }
    });
  });

  it('updates document lang attribute', async () => {
    render(
      <LocaleProvider initialLocale="en">
        <div>Content</div>
      </LocaleProvider>
    );

    await waitFor(() => {
      expect(document.documentElement.lang).toBe('en');
    });
  });

  it('updates OG locale meta tag', async () => {
    render(
      <LocaleProvider initialLocale="en">
        <div>Content</div>
      </LocaleProvider>
    );

    await waitFor(() => {
      const meta = document.querySelector('meta[property="og:locale"]');
      expect(meta?.getAttribute('content')).toBe('en_US');
    });
  });

  // Title / description / og:title / og:description / twitter:title /
  // twitter:description are owned by App's route-aware effect, not the
  // LocaleProvider. See src/App.tsx — moved there to avoid the
  // child-fires-before-parent useEffect ordering race that would let
  // LocaleProvider clobber the /designer and /baseplate route titles
  // on locale change.
});
