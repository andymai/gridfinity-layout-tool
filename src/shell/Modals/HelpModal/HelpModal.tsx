/**
 * Help modal — keyboard shortcuts catalog + tips reference.
 *
 * Splits across:
 *   - `helpModalStyles`         — shared style objects + shortcut types
 *   - `helpModalShortcutData`   — SHORTCUT_CATEGORIES catalog (data only)
 *   - `HelpModalSections`       — presentational sub-components
 */

import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { BREAKPOINTS } from '@/core/constants';
import { useCurrentLocale, useTranslation } from '@/i18n';
import { Button, Dialog, SearchInput, SegmentedControl } from '@/design-system';
import { ASK_AI_ICON_PATHS, ICON_PATHS } from '@/shared/constants/iconPaths';
import { DocsLink } from '@/shared/components/DocsLink';
import { ShortcutBadge } from '@/shared/components/ShortcutBadge';
import { SHORTCUT_CATEGORIES } from './helpModalShortcutData';
import {
  ShortcutCategorySection,
  MouseInteractionsSection,
  TouchGesturesSection,
  TipsSection,
  BlockedZonesSection,
  BinClearanceSection,
} from './HelpModalSections';
import { offSettingOf } from './offSettingOf';
import { canOpen } from './useOpenHelpEntry';
import { useSettingEntries } from './useSettingEntries';
import { findHelpEntries } from './looseSearch';
import { HelpSearchResultRow } from './HelpSearchResultRow';
import { useHelpRoute } from './useHelpRoute';
import { useAskAiStore } from '@/features/ask-ai/store/askAiStore';
import type { HelpRoute } from '@/shared/help/helpEntry';
import { shownOffSettings } from '@/shared/help/shownOffSettings';
import { useResponsive } from '@/shared/hooks/useResponsive';
import { useAskAiEntry } from '@/shared/askAi/askAiEntry';
import {
  trackHelpSearchEmpty,
  trackHelpSearchJump,
  trackHelpCommandPaletteFallthrough,
} from '@/shared/analytics/posthog/events';

const ASK_AI_ICON = (
  <svg viewBox="0 0 16 16" className="h-3.5 w-3.5 flex-none" fill="currentColor" aria-hidden="true">
    {ASK_AI_ICON_PATHS.map((d) => (
      <path key={d} d={d} />
    ))}
  </svg>
);

interface HelpModalProps {
  isOpen: boolean;
  onClose: () => void;
  isTablet?: boolean;
}

export function HelpModal({ isOpen, onClose, isTablet = false }: HelpModalProps) {
  const searchRef = useRef<HTMLInputElement>(null);
  return (
    <Dialog.Root
      open={isOpen}
      onClose={onClose}
      size="3xl"
      height="fixed"
      fullScreen="mobile"
      initialFocus={searchRef}
    >
      <HelpContent onClose={onClose} isTablet={isTablet} searchRef={searchRef} />
    </Dialog.Root>
  );
}

type HelpTab = 'shortcuts' | 'tips';

/** Dialog.Root mounts this once per opening, so each opening starts on a clear search. */
interface HelpContentProps {
  onClose: () => void;
  isTablet: boolean;
  searchRef: RefObject<HTMLInputElement | null>;
}

function HelpContent({ onClose, isTablet, searchRef }: HelpContentProps) {
  const t = useTranslation();
  const askAiOn = useAskAiStore((s) => s.available);
  const ask = useAskAiEntry((s) => s.ask);
  const [searchQuery, setSearchQuery] = useState('');
  const currentRoute = useHelpRoute();
  const { viewportWidth } = useResponsive();
  const [activeTab, setActiveTab] = useState<HelpTab>(
    viewportWidth < BREAKPOINTS.SM && currentRoute !== 'layout' ? 'tips' : 'shortcuts'
  );

  const trimmedQuery = searchQuery.trim();
  // The dialog gives focus back when it closes, so the question field takes it one frame later.
  const askAi = ask
    ? (): void => {
        onClose();
        requestAnimationFrame(() => ask({ way: 'help', text: trimmedQuery || undefined }));
      }
    : undefined;
  const isSearching = trimmedQuery.length > 0;

  const allEntries = useSettingEntries(currentRoute);
  const locale = useCurrentLocale();
  const rankedResults = useMemo(() => {
    if (!isSearching) return [];
    return findHelpEntries(allEntries, trimmedQuery, t, currentRoute, locale);
  }, [allEntries, trimmedQuery, isSearching, t, currentRoute, locale]);

  // Telemetry: fire on settled zero-result queries so we don't capture every
  // intermediate substring while the user is still typing (e.g. "x", "xy",
  // "xyz" → just "xyz"). 600ms after the last keystroke is enough to skip
  // mid-typing snapshots without feeling laggy.
  useEffect(() => {
    if (!isSearching || rankedResults.length > 0) return;
    const timer = window.setTimeout(() => {
      trackHelpSearchEmpty(trimmedQuery, currentRoute);
    }, 600);
    return () => window.clearTimeout(timer);
  }, [isSearching, rankedResults.length, trimmedQuery, currentRoute]);

  const tabOptions = useMemo(
    () => [
      { value: 'shortcuts' as const, label: t('help.shortcuts') },
      { value: 'tips' as const, label: t('help.tipsInfo') },
    ],
    [t]
  );

  return (
    <>
      <Dialog.Header title={t('header.help')} closeAriaLabel={t('common.close')} bordered />
      <Dialog.SubHeader className="flex items-center gap-4 max-sm:flex-wrap max-sm:gap-y-3">
        {!isSearching && (
          <SegmentedControl
            options={tabOptions}
            value={activeTab}
            onChange={setActiveTab}
            aria-label={t('header.help')}
          />
        )}
        <SearchInput
          ref={searchRef}
          value={searchQuery}
          onValueChange={setSearchQuery}
          clearLabel={t('layouts.clearSearch')}
          placeholder={t('help.searchPlaceholder')}
          wrapperClassName="min-w-0 max-sm:order-first max-sm:w-full sm:max-w-xs sm:flex-1"
        />
        {/* A phone's row has no room for it beside the search field. */}
        {askAi && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            leftIcon={ASK_AI_ICON}
            className="ml-auto hidden h-8 shrink-0 gap-1.5 px-2.5 sm:inline-flex"
            onClick={askAi}
          >
            {t('askAi.title')}
          </Button>
        )}
        <DocsLink
          label={t('help.readDocs')}
          ariaLabel={t('help.readDocs')}
          labelClassName="hidden sm:inline"
          className={askAi ? 'shrink-0 max-sm:ml-auto' : 'ml-auto shrink-0'}
        />
      </Dialog.SubHeader>
      <Dialog.Body className="py-6 scrollbar-thin">
        {isSearching ? (
          <SearchResultsList
            results={rankedResults}
            query={trimmedQuery}
            currentRoute={currentRoute}
            onJump={onClose}
            onAskAi={askAi}
          />
        ) : activeTab === 'shortcuts' ? (
          <div className="space-y-6">
            <div className="flex items-center gap-3 p-3 rounded-lg bg-accent/10 border border-accent/20">
              <div className="shrink-0 w-8 h-8 rounded-full bg-accent/20 flex items-center justify-center">
                <svg
                  className="w-4 h-4 text-accent"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                >
                  {ICON_PATHS.bolt.map((d) => (
                    <path
                      key={d}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2}
                      d={d}
                    />
                  ))}
                </svg>
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-sm text-content">{t('help.commandPaletteTip')}</p>
              </div>
              <ShortcutBadge keys="K" modifier className="shrink-0" />
            </div>

            {SHORTCUT_CATEGORIES.map((category) => (
              <ShortcutCategorySection
                key={category.id}
                category={{
                  ...category,
                  shortcuts: category.shortcuts.filter((item) => askAiOn || !item.askAi),
                }}
              />
            ))}

            <MouseInteractionsSection />
            {isTablet && <TouchGesturesSection />}
          </div>
        ) : (
          <div className="space-y-6">
            <TipsSection />
            <BlockedZonesSection />
            <BinClearanceSection />
          </div>
        )}
      </Dialog.Body>
    </>
  );
}

interface SearchResultsListProps {
  results: ReturnType<typeof findHelpEntries>;
  query: string;
  currentRoute: HelpRoute;
  onJump: () => void;
  onAskAi?: () => void;
}

function SearchResultsList({
  results,
  query,
  currentRoute,
  onJump,
  onAskAi,
}: SearchResultsListProps) {
  const t = useTranslation();
  const { isDesktop } = useResponsive();
  // The dialog covers the panel, so what is off stays the same while it is open.
  const [readOff] = useState(shownOffSettings);
  const openCommandPalette = () => {
    trackHelpCommandPaletteFallthrough(query, currentRoute);
    window.dispatchEvent(new CustomEvent('open-command-palette', { detail: { query } }));
    onJump();
  };

  if (results.length === 0) {
    return (
      <div className="text-center py-10 px-4 space-y-4">
        <p className="text-content-tertiary text-sm">{t('help.noResultsFor', { query })}</p>
        <div className="flex flex-wrap items-center justify-center gap-2">
          {onAskAi && (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              leftIcon={ASK_AI_ICON}
              onClick={onAskAi}
            >
              {t('help.askAiWithQuery')}
            </Button>
          )}
          <Button type="button" variant="secondary" size="sm" onClick={openCommandPalette}>
            {t('help.openCommandPaletteWithQuery')}
          </Button>
        </div>
      </div>
    );
  }
  return (
    <ul aria-label={t('help.searchResultsAriaLabel')} className="space-y-1">
      {results.map(({ entry }, index) => {
        const off = offSettingOf(entry, readOff);
        return (
          <li key={entry.id}>
            <HelpSearchResultRow
              entry={entry}
              off={off}
              showJumpButton={canOpen(entry, currentRoute, isDesktop, off)}
              onJump={() => {
                trackHelpSearchJump(entry.id, query, index);
                onJump();
              }}
            />
          </li>
        );
      })}
    </ul>
  );
}
