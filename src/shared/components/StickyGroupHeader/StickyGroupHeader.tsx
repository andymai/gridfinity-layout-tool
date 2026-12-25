/**
 * Collapsible group header with sticky positioning.
 *
 * Shows a title bar that sticks to the top of its scroll container.
 * Clicking it collapses/expands the children with a smooth transition.
 * An optional summary string is rendered inline in the header row; it is
 * always visible (dimmer when expanded, full color when collapsed) so users
 * retain quick-glance context regardless of state.
 */

import type {
  CSSProperties,
  FocusEvent,
  KeyboardEvent,
  PointerEvent,
  ReactNode,
  RefObject,
} from 'react';
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import {
  Button,
  focusRing,
  intentBackgrounds,
  intentText,
  interactiveTransition,
  showFoldProps,
  showLabelProps,
  useRevealWithin,
} from '@/design-system';
import { cn } from '@/design-system/cn';
import { ChevronDownIcon } from '@/design-system/Icon';
import { useTranslation } from '@/i18n';
import { motionReduced } from '@/shared/utils/motionReduced';
import { docsSectionHref } from '@/shared/constants/docsSections';
import type { DocsSection } from '@/shared/constants/docsSections';

/**
 * `band` is for a panel whose groups hold their own small-caps sub-headers:
 * the default header is set in that same style, so with several groups open
 * the two levels read alike and a group's end is hard to find.
 */
export type StickyGroupHeaderVariant = 'default' | 'band';

// `--bar-height` starts as the height of a bar with one line, for a panel that is
// collapsed at first and has no bar to measure.
const ROOT_CLASS: Record<StickyGroupHeaderVariant, string> = {
  default: 'border-b border-stroke-subtle [--bar-height:calc(var(--space-panel)*1.5+1rem+1px)]',
  band: '[--bar-height:calc(var(--space-panel)*1.25+1.25rem)]',
};

const BAR_CLASS: Record<StickyGroupHeaderVariant, string> = {
  default: 'backdrop-blur-sm bg-surface-secondary/90 border-b border-stroke-subtle/50',
  band: 'bg-surface-secondary shadow-[0_-1px_0_0_var(--color-stroke)]',
};

// The rule of a band is a shadow of its bar. A border on the group would be
// under the bar above it, which is opaque, and a border on the bar would add to
// the height that the places of the stuck bars count on.
const EDGED_BAND_CLASS =
  'shadow-[0_-1px_0_0_var(--color-stroke),0_1px_0_0_var(--color-stroke-subtle)]';

/** Its place in a list that opens one section at a time. */
export interface SectionPlace {
  readonly index: number;
  readonly count: number;
}

// Without a box of its own a section can't hold its bar back, so the bar sticks
// in the whole list: under the bars before it, and over the bars after it.
const PLACED_ROOT_CLASS =
  'tall-sections:contents tall-sections:[--stuck-heading:calc(var(--bar-height)*(var(--before)+1))] tall-sections:[--stuck-below:calc(var(--bar-height)*var(--after))]';
const PLACED_BAR_CLASS =
  'tall-sections:top-[calc(var(--bar-height)*var(--before))] tall-sections:bottom-[calc(var(--bar-height)*var(--after))]';

// What the keyboard or a jump goes to stops clear of the bars. The bars show
// already, so the margins are for what a section holds and not for the scroller.
const PLACED_BODY_CLASS =
  'transition-opacity duration-200 tall-sections:**:scroll-mt-(--stuck-heading) tall-sections:**:scroll-mb-(--stuck-below)';

// Extra space under a band's last row marks where a long group ends. It sits
// inside the collapsing row's child, since padding on that child would stay
// visible when the row folds to zero.
const BODY_CLASS: Record<StickyGroupHeaderVariant, string | undefined> = {
  default: undefined,
  band: 'pb-[calc(var(--space-panel)*0.5)]',
};

function scrollParent(el: HTMLElement): HTMLElement | null {
  for (let node = el.parentElement; node; node = node.parentElement) {
    if (/(auto|scroll)/.test(getComputedStyle(node).overflowY)) return node;
  }
  return null;
}

// A band sits on the panel's own surface, so once it sticks over scrolled
// content it needs an edge. A marker at the top of the group leaves the scroll
// area exactly when the bar sticks.
function useStuck(enabled: boolean) {
  const markerRef = useRef<HTMLDivElement>(null);
  const [stuck, setStuck] = useState(false);
  useEffect(() => {
    const marker = markerRef.current;
    if (!enabled || !marker || !('IntersectionObserver' in window)) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        const rootTop = entry.rootBounds?.top ?? 0;
        setStuck(!entry.isIntersecting && entry.boundingClientRect.top < rootTop);
      },
      { root: scrollParent(marker) }
    );
    observer.observe(marker);
    return () => observer.disconnect();
  }, [enabled]);
  return { markerRef, stuck };
}

/** A jump stops clear of the bar, which gets taller when a long summary wraps. */
function useBarHeight(barRef: RefObject<HTMLElement | null>) {
  const rootRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const bar = barRef.current;
    if (!bar) return;
    const observer = new ResizeObserver(() => {
      const { height } = bar.getBoundingClientRect();
      if (height > 0) rootRef.current?.style.setProperty('--bar-height', `${height}px`);
    });
    observer.observe(bar);
    return () => observer.disconnect();
  }, [barRef]);
  return rootRef;
}

/**
 * A section that opens shows its start, and as much of the rest as there is room
 * for. The section that folds in the same step can be a long one above it, and
 * what comes before the first section can leave little room below.
 */
function useOpensInView(opened: boolean, markerRef: RefObject<HTMLElement | null>) {
  const barRef = useRef<HTMLDivElement>(null);
  const wasOpened = useRef(opened);
  useLayoutEffect(() => {
    const opens = opened && !wasOpened.current;
    wasOpened.current = opened;
    const bar = barRef.current;
    const body = bar?.nextElementSibling;
    const scroller = bar && scrollParent(bar);
    if (!opens || !body || !scroller || !markerRef.current) return;
    const view = scroller.getBoundingClientRect();
    const { top, bottom } = getComputedStyle(bar);
    const toItsPlace =
      markerRef.current.getBoundingClientRect().top - view.top - (parseFloat(top) || 0);
    const cutOff = body.getBoundingClientRect().bottom - view.bottom + (parseFloat(bottom) || 0);
    const by = Math.min(toItsPlace, Math.max(cutOff, 0));
    if (by === 0) return;
    const glides = by > 0 && !motionReduced();
    scroller.scrollBy({ top: by, behavior: glides ? 'smooth' : 'instant' });
  }, [opened, markerRef]);
  return barRef;
}

/**
 * After a click, the next key brings out the focus ring, although a view key such
 * as `3` is not for the heading. Its mark holds until the keyboard uses the heading.
 */
const pointed = {
  onPointerDown: ({ currentTarget }: PointerEvent<HTMLElement>): void => {
    currentTarget.toggleAttribute('data-pointed', true);
  },
  onKeyDown: ({ key, currentTarget }: KeyboardEvent<HTMLElement>): void => {
    if (key === 'Enter' || key === ' ') currentTarget.removeAttribute('data-pointed');
  },
  onBlur: ({ currentTarget }: FocusEvent<HTMLElement>): void => {
    currentTarget.removeAttribute('data-pointed');
  },
};

const BUTTON_CLASS: Record<StickyGroupHeaderVariant, string> = {
  default: 'px-(--space-panel) py-[calc(var(--space-panel)*0.75)] hover:bg-surface-hover/50',
  band: 'px-(--space-panel) py-[calc(var(--space-panel)*0.625)] hover:bg-surface-hover',
};

const TITLE_CLASS: Record<StickyGroupHeaderVariant, string> = {
  default: 'text-label font-bold text-content-tertiary uppercase tracking-widest',
  band: 'text-title text-content',
};

interface StickyGroupHeaderBaseProps {
  title: string;
  defaultExpanded?: boolean;
  summary?: string;
  /** Optional short label rendered as a pill next to the title (e.g. "Experimental").
   *  Typed as `string` so the badge can't accidentally hold an interactive element
   *  inside the collapse `<Button>`. */
  badge?: string;
  /** Accessible name for the "changed from defaults" dot. Setting it shows the
   *  dot; there is no separate boolean, so the mark cannot exist unlabelled:
   *  the dot itself is aria-hidden and would otherwise be visual-only. */
  modifiedLabel?: string;
  variant?: StickyGroupHeaderVariant;
  place?: SectionPlace;
  /** Buttons for the group (add, sort, manage), beside the header rather than inside its toggle. */
  actions?: ReactNode;
  /** Adds a link to this group's docs section, below its settings. */
  docsSection?: DocsSection;
  /** A feature tip for the group, outside the toggle. */
  tip?: ReactNode;
  children: ReactNode;
}

// Discriminated union: providing `expanded` requires `onExpandedChange` so the
// header can't silently freeze. Either go fully controlled or fully uncontrolled.
type StickyGroupHeaderProps = StickyGroupHeaderBaseProps &
  (
    | { expanded?: undefined; onExpandedChange?: undefined }
    | { expanded: boolean; onExpandedChange: (next: boolean) => void }
  );

export function StickyGroupHeader({
  title,
  defaultExpanded = true,
  expanded: controlledExpanded,
  onExpandedChange,
  summary,
  badge,
  modifiedLabel,
  variant = 'default',
  place,
  actions,
  docsSection,
  tip,
  children,
}: StickyGroupHeaderProps) {
  const t = useTranslation();
  const [internalExpanded, setInternalExpanded] = useState(defaultExpanded);
  const isControlled = controlledExpanded !== undefined;
  const expanded = isControlled ? controlledExpanded : internalExpanded;
  const setExpanded = (next: boolean) => {
    if (!isControlled) setInternalExpanded(next);
    onExpandedChange?.(next);
  };
  const [hasToggled, setHasToggled] = useState(false);
  const contentId = useId();
  const { markerRef, stuck } = useStuck(variant === 'band');
  const barRef = useOpensInView(place !== undefined && expanded, markerRef);
  const rootRef = useBarHeight(barRef);
  useRevealWithin(rootRef, () => {
    if (expanded) return;
    setHasToggled(true);
    setExpanded(true);
  });

  return (
    <div
      ref={rootRef}
      className={cn(
        '[--stuck-heading:var(--bar-height)]',
        ROOT_CLASS[variant],
        place && PLACED_ROOT_CLASS
      )}
      style={
        place &&
        ({ '--before': place.index, '--after': place.count - 1 - place.index } as CSSProperties)
      }
      data-variant={variant}
    >
      {variant === 'band' && <div ref={markerRef} aria-hidden="true" />}
      <div
        ref={barRef}
        {...showLabelProps(title, 'group')}
        data-stuck={stuck || undefined}
        className={cn(
          'group/header sticky top-0 z-10 flex items-center',
          BAR_CLASS[variant],
          (stuck || (place && expanded)) && EDGED_BAND_CLASS,
          place && PLACED_BAR_CLASS
        )}
      >
        {/* The accordion pattern: the toggle sits inside a heading, so each group
            is a stop in a screen reader's heading navigation. */}
        <h2 className="flex min-w-0 flex-1">
          <Button
            type="button"
            variant="ghost"
            touchTarget={false}
            className={cn(
              'flex min-w-0 flex-1 flex-wrap items-center justify-start gap-2 rounded-none transition-colors focus-visible:rounded-lg focus-visible:outline-offset-[-4px]! data-pointed:outline-none!',
              BUTTON_CLASS[variant]
            )}
            {...pointed}
            onClick={() => {
              setHasToggled(true);
              setExpanded(!expanded);
            }}
            aria-expanded={expanded}
            aria-controls={contentId}
          >
            <ChevronDownIcon
              className={cn(
                'transition-transform duration-200',
                variant === 'band' ? 'text-content-secondary' : 'text-content-tertiary',
                expanded ? 'rotate-0' : '-rotate-90'
              )}
              size={variant === 'band' ? 'sm' : 'xs'}
            />
            <span className={cn('whitespace-nowrap', TITLE_CLASS[variant])}>{title}</span>
            {modifiedLabel && (
              <>
                {/* `title` as well as the sr-only text: a bare dot is unexplained
                for anyone who can see it, and "changed" reads as "unsaved"
                without the wording to correct it. */}
                <span
                  title={modifiedLabel}
                  aria-hidden="true"
                  data-testid="group-modified-dot"
                  className="h-1.5 w-1.5 shrink-0 rounded-full bg-accent"
                />
                <span className="sr-only">{modifiedLabel}</span>
              </>
            )}
            {badge && (
              <span
                className={`inline-flex items-center rounded px-1.5 py-0.5 text-micro font-semibold uppercase tracking-wide ${intentBackgrounds.info} ${intentText.info}`}
              >
                {badge}
              </span>
            )}
            {summary && (
              <span
                className={`ml-auto max-w-full shrink-0 truncate text-xs font-normal tabular-nums transition-colors ${
                  expanded ? 'text-content-tertiary/70' : 'text-content-tertiary'
                }`}
              >
                {summary}
              </span>
            )}
          </Button>
        </h2>
        {(actions || tip) && (
          <div className="flex shrink-0 items-center gap-0.5 pr-[calc(var(--space-panel)-0.25rem)]">
            {/* Opacity, not removal, so the summary does not move. An open tip's card
                takes focus out of the header, so the expanded state also shows it. */}
            {tip && (
              <div className="transition-opacity [@media(hover:hover)]:opacity-0 group-hover/header:opacity-100 group-focus-within/header:opacity-100 has-[[aria-expanded=true]]:opacity-100">
                {tip}
              </div>
            )}
            {actions}
          </div>
        )}
      </div>

      <div
        id={contentId}
        role="region"
        aria-label={title}
        aria-hidden={!expanded}
        inert={!expanded ? true : undefined}
        {...showFoldProps}
        className={cn(
          'grid',
          place
            ? PLACED_BODY_CLASS
            : hasToggled && 'transition-[grid-template-rows,opacity] duration-200',
          expanded ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'
        )}
      >
        <div className="overflow-hidden">
          <div className={BODY_CLASS[variant]}>
            {children}
            {docsSection && (
              <div className="px-(--space-panel) pt-1 pb-[calc(var(--space-panel)*0.5)]">
                <a
                  href={docsSectionHref(docsSection)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={cn(
                    'rounded text-xs text-content-tertiary hover:text-content hover:underline',
                    interactiveTransition,
                    ...focusRing
                  )}
                >
                  {t('common.openSectionDocs', { section: title })}
                </a>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
