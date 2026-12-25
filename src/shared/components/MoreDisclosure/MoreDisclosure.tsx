/**
 * The panel's one progressive-disclosure idiom: a chevron row folding
 * secondary controls, replacing the old mix of AdvancedDisclosure,
 * Collapsible-"Advanced" and FeatureToggle-"Customize" spellings.
 *
 * Opens itself when its values are non-default — a customization must never
 * be invisible — but unlike the old forceOpen lock the user can always close
 * it; a later false→true transition (a jump link or quick fix changed a value
 * inside) re-opens it. Children stay mounted while closed (`inert` + hidden)
 * so help-jump deep links can find their target, and the disclosure listens
 * for the dispatcher's broadcast to open itself when the target is a
 * descendant.
 */

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  Button,
  ChevronDownIcon,
  cn,
  showFoldProps,
  showLabelProps,
  useRevealWithin,
} from '@/design-system';
import { useTranslation } from '@/i18n';
import {
  HELP_JUMP_ANY_EVENT,
  HELP_TARGET_ATTR,
  type HelpJumpEventDetail,
} from '@/shared/help/helpJumpDispatcher';

export interface MoreDisclosureProps {
  /** Row label. Defaults to the shared "More". */
  readonly label?: string;
  /** Compact summary of the folded values, shown while closed. */
  readonly summary?: string;
  /** Values inside differ from their defaults: auto-open and dot the row. */
  readonly nonDefault?: boolean;
  /** Starts open. Non-default values open it regardless. */
  readonly defaultOpen?: boolean;
  /** Controlled open state, for a parent that coordinates several folds. */
  readonly open?: boolean;
  readonly onOpenChange?: (open: boolean) => void;
  /** Beside the label, e.g. a warning marker. */
  readonly badge?: ReactNode;
  readonly children: ReactNode;
  readonly className?: string;
}

export function MoreDisclosure({
  label,
  summary,
  nonDefault = false,
  defaultOpen = false,
  open: controlledOpen,
  onOpenChange,
  badge,
  children,
  className,
}: MoreDisclosureProps) {
  const t = useTranslation();
  const [ownOpen, setOwnOpen] = useState(defaultOpen || nonDefault);
  const open = controlledOpen ?? ownOpen;
  const setOpen = useCallback(
    (next: boolean): void => {
      if (controlledOpen === undefined) setOwnOpen(next);
      onOpenChange?.(next);
    },
    [controlledOpen, onOpenChange]
  );
  const contentRef = useRef<HTMLDivElement>(null);
  const prevNonDefault = useRef(nonDefault);

  useEffect(() => {
    if (nonDefault && !prevNonDefault.current) setOpen(true);
    prevNonDefault.current = nonDefault;
  }, [nonDefault, setOpen]);

  useEffect(() => {
    const handler = (e: Event) => {
      const detail = (e as CustomEvent<HelpJumpEventDetail | undefined>).detail;
      if (!detail?.controlId || !contentRef.current) return;
      const selector = `[${HELP_TARGET_ATTR}="${CSS.escape(detail.controlId)}"]`;
      const target = document.querySelector(selector);
      // Open when the jump lands inside this disclosure OR on a marker that
      // wraps it (a section-level target whose controls are the fold).
      const wraps = detail.opensFolds !== false && target?.contains(contentRef.current);
      if (target && (wraps || contentRef.current.contains(target))) setOpen(true);
    };
    window.addEventListener(HELP_JUMP_ANY_EVENT, handler);
    return () => window.removeEventListener(HELP_JUMP_ANY_EVENT, handler);
  }, [setOpen]);
  const rootRef = useRef<HTMLDivElement>(null);
  useRevealWithin(rootRef, () => {
    if (!open) setOpen(true);
  });

  return (
    <div ref={rootRef} className={className}>
      <div
        className="flex items-center gap-2"
        {...(label === undefined ? {} : showLabelProps(label, 'more'))}
      >
        <Button
          variant="ghost"
          type="button"
          onClick={() => setOpen(!open)}
          aria-expanded={open}
          className="flex h-auto shrink-0 items-center gap-1.5 whitespace-nowrap px-0 py-0 text-label font-normal text-content-tertiary transition-colors hover:bg-transparent hover:text-content-secondary"
        >
          <ChevronDownIcon
            size="xs"
            className={cn('transition-transform', open ? 'rotate-0' : '-rotate-90')}
            aria-hidden="true"
          />
          <span>{label ?? t('common.more')}</span>
          {badge}
          {!open && nonDefault && (
            <span
              aria-hidden="true"
              data-testid="more-modified-dot"
              className="h-1.5 w-1.5 rounded-full bg-accent"
            />
          )}
        </Button>
        {/* Outside the button so the summary never pollutes its accessible name. */}
        {!open && summary && (
          <span className="min-w-0 truncate text-label font-medium text-content-secondary">
            {summary}
          </span>
        )}
      </div>
      {/* Children stay mounted while closed so a help-jump can find its
          target; `inert` + aria-hidden take them out of tab order and the
          accessibility tree, matching Collapsible's contract. */}
      <div
        ref={contentRef}
        role="region"
        aria-label={label ?? t('common.more')}
        aria-hidden={!open}
        inert={!open ? true : undefined}
        {...showFoldProps}
        className={cn(
          // `-mx-2 px-2` widens the clip box without moving the content, the
          // same trick Collapsible uses so full-row controls that bleed their
          // hover surface outward keep their rounded corners under the
          // max-height clip.
          'overflow-hidden -mx-2 px-2',
          open ? 'ml-1.5 mt-2 max-h-none space-y-2 opacity-100' : 'max-h-0 opacity-0'
        )}
      >
        {children}
      </div>
    </div>
  );
}
