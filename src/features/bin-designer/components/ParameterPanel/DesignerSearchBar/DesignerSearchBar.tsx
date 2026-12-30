import { useResponsive } from '@/shared/hooks/useResponsive';
import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { Input, IconButton, SearchIcon, XIcon } from '@/design-system';
import { useSettingsStore } from '@/core/store/settings';
import { useTranslation } from '@/i18n';
import { SubHeader } from '@/shared/components/PanelText';
import { useFeatureFlag } from '@/shared/hooks/useFeatureFlag';
import { useDesignerStore } from '@/features/bin-designer/store';
import { jumpToDesignerControl } from '@/features/bin-designer/settingsManifest';
import { selectCanStartScan } from '@/features/bin-designer/utils/startScan';
import { useDesignHasText } from '@/features/bin-designer/hooks/useDesignHasText';
import {
  useDesignerSettingsSearch,
  type DesignerSearchResult,
} from '@/features/bin-designer/search/useDesignerSettingsSearch';
import type { HighlightRange } from '@/features/bin-designer/search/matcher';
import { showAvailability } from '@/features/bin-designer/search/controlAvailability';
import { offSettings } from '@/features/bin-designer/search/offSettings';
import { showOffSettings } from '@/shared/help/shownOffSettings';

interface DesignerSearchBarProps {
  readonly splitOptionsShown: boolean;
}

/** Renders `label` with the matched ranges emphasized. */
function highlighted(label: string, ranges: readonly HighlightRange[]): ReactNode {
  if (ranges.length === 0) return label;
  const parts: ReactNode[] = [];
  let cursor = 0;
  for (const [start, end] of ranges) {
    if (start > cursor) parts.push(label.slice(cursor, start));
    parts.push(
      <span key={start} className="font-semibold text-content">
        {label.slice(start, end)}
      </span>
    );
    cursor = end;
  }
  if (cursor < label.length) parts.push(label.slice(cursor));
  return parts;
}

/**
 * A search field pinned at the top of the designer panel. Typing matches any
 * control or sub-option by name or synonym, ranked, with the match highlighted
 * and the owning section shown as a breadcrumb; an empty field lists the
 * sections by category to browse. Selecting a result jumps the panel to the
 * section that holds it (the same deep-link the Help modal uses).
 */
export function DesignerSearchBar({ splitOptionsShown }: DesignerSearchBarProps) {
  const t = useTranslation();
  const style = useDesignerStore((s) => s.params.style);
  const hasText = useDesignHasText();
  const slideTrayEnabled = useFeatureFlag('sliding_tray');
  const lidEnabled = useDesignerStore((s) => s.params.lid.enabled);
  const scanAvailable = useDesignerStore(selectCanStartScan);
  const { isDesktop } = useResponsive();
  // Memoized so the search hook's `useMemo` isn't defeated by a fresh object
  // every render.
  const ctx = useMemo(
    () => ({
      style,
      hasText,
      splitOptionsShown,
      slideTrayEnabled,
      lidEnabled,
      scanAvailable,
      toolSetAvailable: scanAvailable && isDesktop,
    }),
    [style, hasText, splitOptionsShown, slideTrayEnabled, lidEnabled, scanAvailable, isDesktop]
  );
  useEffect(() => showAvailability(ctx), [ctx]);
  useEffect(
    () =>
      showOffSettings(() => {
        const { params, ui } = useDesignerStore.getState();
        const { shapeEditorOpen, halfGridMode } = ui;
        const { nozzleSizeMm } = useSettingsStore.getState().settings.printSettings;
        return offSettings(params, ctx, { nozzleSizeMm, shapeEditorOpen, halfGridMode }, t);
      }),
    [ctx, t]
  );

  const [query, setQuery] = useState('');
  const [focused, setFocused] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listboxId = useId();

  const results = useDesignerSettingsSearch(query, ctx);
  const browsing = query.trim().length === 0;
  const open = focused;
  // Clamp: `results` can shrink (a param/view change) while the query is
  // unchanged, leaving `activeIndex` past the end.
  const activeOption = results.length > 0 ? Math.min(activeIndex, results.length - 1) : -1;

  const choose = (index: number) => {
    const result = results.at(index);
    if (!result) return;
    jumpToDesignerControl(result.controlId, result.target);
    setQuery('');
    setActiveIndex(0);
    inputRef.current?.blur();
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') {
      if (query) {
        e.stopPropagation();
        e.preventDefault();
        setQuery('');
        setActiveIndex(0);
      } else {
        inputRef.current?.blur();
      }
      return;
    }
    if (results.length === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((i) => (i + 1) % results.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((i) => (i - 1 + results.length) % results.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      choose(activeOption);
    }
  };

  return (
    <div className="relative min-w-0 flex-1">
      <div className="relative">
        <Input
          ref={inputRef}
          type="search"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setActiveIndex(0);
          }}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onKeyDown={handleKeyDown}
          fullWidth
          size="sm"
          className="pl-2"
          leftIcon={<SearchIcon size="sm" />}
          rightIcon={
            query ? (
              <IconButton
                size="sm"
                variant="ghost"
                // Keep focus on the input so the dropdown stays open after clearing.
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  setQuery('');
                  setActiveIndex(0);
                  inputRef.current?.focus();
                }}
                aria-label={t('common.clear')}
              >
                <XIcon size="sm" />
              </IconButton>
            ) : undefined
          }
          placeholder={t('settings.search.placeholder')}
          aria-label={t('settings.search.placeholder')}
          role="combobox"
          aria-expanded={open}
          aria-controls={listboxId}
          aria-activedescendant={
            open && activeOption >= 0 ? `${listboxId}-opt-${activeOption}` : undefined
          }
          aria-autocomplete="list"
        />

        {open &&
          (results.length === 0 ? (
            <div
              role="status"
              className="absolute inset-x-0 top-full z-30 mt-1 rounded-lg border border-stroke bg-surface-secondary px-3 py-2 text-sm text-content-tertiary shadow-xl"
            >
              {t('settings.search.noResults', { query })}
            </div>
          ) : (
            <div
              id={listboxId}
              role="listbox"
              // Chromium makes a scroll container with no Tab stop inside a Tab stop itself.
              // Tab from the field would land here, and the list unmounts when the field loses focus.
              tabIndex={-1}
              // A press on a row, or on the scrollbar of a list that can take focus, must leave the focus in the field.
              onMouseDown={(e) => e.preventDefault()}
              className="absolute inset-x-0 top-full z-30 mt-1 max-h-80 overflow-y-auto rounded-lg border border-stroke bg-surface-secondary py-1 shadow-xl scrollbar-thin"
            >
              {results.map((result, index) => (
                <ResultRow
                  key={result.id}
                  result={result}
                  index={index}
                  active={index === activeOption}
                  listboxId={listboxId}
                  showCategoryHeader={browsing && result.category !== results[index - 1]?.category}
                  searching={!browsing}
                  onChoose={() => choose(index)}
                  onHover={() => setActiveIndex(index)}
                />
              ))}
            </div>
          ))}
      </div>
    </div>
  );
}

function ResultRow({
  result,
  index,
  active,
  listboxId,
  showCategoryHeader,
  searching,
  onChoose,
  onHover,
}: {
  readonly result: DesignerSearchResult;
  readonly index: number;
  readonly active: boolean;
  readonly listboxId: string;
  readonly showCategoryHeader: boolean;
  readonly searching: boolean;
  readonly onChoose: () => void;
  readonly onHover: () => void;
}) {
  // In search mode every row states where it lives: a sub-option shows its
  // parent section, a section shows its category.
  const location = result.breadcrumb ?? result.categoryLabel;
  return (
    <>
      {showCategoryHeader && (
        <div role="presentation" className="px-3 pb-1 pt-2">
          <SubHeader>{result.categoryLabel}</SubHeader>
        </div>
      )}
      {/* oxlint-disable-next-line jsx-a11y/click-events-have-key-events -- listbox option; keyboard is handled on the combobox input (Arrow/Enter), options aren't individually focusable */}
      <div
        id={`${listboxId}-opt-${index}`}
        role="option"
        aria-selected={active}
        tabIndex={-1}
        onClick={onChoose}
        onMouseEnter={onHover}
        className={`flex w-full cursor-pointer flex-col px-3 py-1.5 text-left ${
          active ? 'bg-surface-hover' : ''
        }`}
      >
        <span className={`truncate text-sm ${active ? 'text-content' : 'text-content-secondary'}`}>
          {highlighted(result.label, result.highlight)}
        </span>
        {searching && <span className="truncate text-xs text-content-tertiary">{location}</span>}
      </div>
    </>
  );
}
